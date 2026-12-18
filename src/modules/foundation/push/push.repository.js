'use strict';

const {
  MongoRepository,
  RECORD_STATUS,
  UniqueNumberUtil,
  applyMongoTimeout,
} = require('../internal');
const {
  PushDevice,
  PushCampaign,
  PushDelivery,
  PushRead,
} = require('./push.model');

const SAFE_DEVICE_FIELDS = [
  'accountType',
  'accountId',
  'accountName',
  'accountEmail',
  'companyId',
  'label',
  'platform',
  'userAgent',
  'lastHeartbeatAt',
  'lastPushAt',
  'lastPushStatus',
  'failureCount',
  'revokedAt',
  'revokedReason',
  'recordStatus',
  'createdAt',
  'updatedAt',
].join(' ');

const SECRET_DEVICE_FIELDS = '+endpoint +keys.p256dh +keys.auth';

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function paginationMeta(total, page, limit) {
  const totalPages = Math.ceil(total / limit);
  return {
    total,
    page: +page,
    limit: +limit,
    totalPages,
    hasNext: page < totalPages,
    hasPrev: page > 1,
  };
}

class PushRepository extends MongoRepository {
  constructor() {
    super(PushDevice);
    this.campaignModel = PushCampaign;
    this.deliveryModel = PushDelivery;
    this.readModel = PushRead;
  }

  /**
   * Busca por hash de endpoint incluyendo eliminados/revocados: el registro
   * explícito del usuario debe revivir su suscripción sin chocar con el índice.
   */
  async findRegistrationByHash(endpointHash) {
    const doc = await this._applyTimeout(
      this.model.findOne({ endpointHash }).select(SAFE_DEVICE_FIELDS).lean(),
    );
    return this.normalizeOutput(doc);
  }

  async findSafeById(id) {
    const doc = await this._applyTimeout(
      this.model
        .findOne({ _id: id, recordStatus: { $ne: RECORD_STATUS.DELETED } })
        .select(SAFE_DEVICE_FIELDS)
        .lean(),
    );
    return this.normalizeOutput(doc);
  }

  async listByAccount(accountType, accountId) {
    const docs = await this._applyTimeout(
      this.model
        .find({
          accountType,
          accountId,
          revokedAt: null,
          recordStatus: RECORD_STATUS.ACTIVE,
        })
        .select(SAFE_DEVICE_FIELDS)
        .sort({ createdAt: -1 })
        .lean(),
    );
    return docs.map((doc) => this.normalizeOutput(doc));
  }

  async listAllDevices({
    page = 1,
    limit = 20,
    search = null,
    status = null,
    accountType = null,
    platform = null,
    onlineThreshold,
  } = {}) {
    const conditions = [{ recordStatus: { $ne: RECORD_STATUS.DELETED } }];
    if (accountType) conditions.push({ accountType });
    if (platform) conditions.push({ platform });

    if (status === 'invalid') {
      conditions.push({ revokedAt: { $ne: null } });
    } else if (status === 'online') {
      conditions.push({ revokedAt: null, lastHeartbeatAt: { $gte: onlineThreshold } });
    } else if (status === 'offline') {
      conditions.push({
        revokedAt: null,
        $or: [
          { lastHeartbeatAt: null },
          { lastHeartbeatAt: { $lt: onlineThreshold } },
        ],
      });
    }

    if (search) {
      const regex = new RegExp(escapeRegex(search), 'i');
      conditions.push({
        $or: [
          { label: regex },
          { accountName: regex },
          { accountEmail: regex },
          { userAgent: regex },
        ],
      });
    }

    const query = conditions.length === 1 ? conditions[0] : { $and: conditions };
    const skip = (page - 1) * limit;
    const [docs, total] = await Promise.all([
      this._applyTimeout(
        this.model
          .find(query)
          .select(SAFE_DEVICE_FIELDS)
          .sort({ createdAt: -1, _id: -1 })
          .skip(skip)
          .limit(limit)
          .lean(),
      ),
      this._applyTimeout(this.model.countDocuments(query)),
    ]);

    return {
      data: docs.map((doc) => this.normalizeOutput(doc)),
      pagination: paginationMeta(total, page, limit),
    };
  }

  async summary(onlineThreshold) {
    const notDeleted = { recordStatus: { $ne: RECORD_STATUS.DELETED } };
    const [total, invalid, online] = await Promise.all([
      this._applyTimeout(this.model.countDocuments(notDeleted)),
      this._applyTimeout(this.model.countDocuments({ ...notDeleted, revokedAt: { $ne: null } })),
      this._applyTimeout(this.model.countDocuments({
        ...notDeleted,
        revokedAt: null,
        lastHeartbeatAt: { $gte: onlineThreshold },
      })),
    ]);
    const active = Math.max(0, total - invalid);
    return {
      total,
      online,
      offline: Math.max(0, active - online),
      invalid,
    };
  }

  async findDeliverableAll() {
    const docs = await this._applyTimeout(
      this.model
        .find({ revokedAt: null, recordStatus: RECORD_STATUS.ACTIVE })
        .select(`${SAFE_DEVICE_FIELDS} ${SECRET_DEVICE_FIELDS}`)
        .lean(),
    );
    return docs.map((doc) => this.normalizeOutput(doc));
  }

  async findByIdsWithSecrets(ids) {
    if (!ids.length) return [];
    const docs = await this._applyTimeout(
      this.model
        .find({ _id: { $in: ids }, recordStatus: { $ne: RECORD_STATUS.DELETED } })
        .select(`${SAFE_DEVICE_FIELDS} ${SECRET_DEVICE_FIELDS}`)
        .lean(),
    );
    return docs.map((doc) => this.normalizeOutput(doc));
  }

  /**
   * Alta/reactivación atómica por endpointHash. Si el dispositivo existía
   * (incluso revocado o eliminado), se reactiva con la nueva suscripción y
   * propietario; un reintento concurrente resuelve por el índice único.
   */
  async saveRegistration(endpointHash, data, actorId = null) {
    const existing = await this._applyTimeout(
      this.model.findOne({ endpointHash }).select('_id').lean(),
    );
    if (existing) {
      const doc = await this._applyTimeout(
        this.model
          .findOneAndUpdate(
            { _id: existing._id },
            { $set: { ...data, updatedBy: actorId } },
            { returnDocument: 'after' },
          )
          .select(SAFE_DEVICE_FIELDS),
      );
      return { device: this.normalizeOutput(doc), created: false };
    }

    try {
      const created = await this.model.create({
        ...data,
        _id: UniqueNumberUtil.generateRaw(),
        endpointHash,
        createdBy: actorId,
        updatedBy: actorId,
      });
      const device = await this.findSafeById(created._id);
      return { device, created: true };
    } catch (error) {
      if (error?.code !== 11000) throw error;
      const doc = await this._applyTimeout(
        this.model
          .findOneAndUpdate(
            { endpointHash },
            { $set: { ...data, updatedBy: actorId } },
            { returnDocument: 'after' },
          )
          .select(SAFE_DEVICE_FIELDS),
      );
      return { device: this.normalizeOutput(doc), created: false };
    }
  }

  async touchHeartbeat(id, accountType, accountId, at = new Date()) {
    const doc = await this._applyTimeout(
      this.model
        .findOneAndUpdate(
          {
            _id: id,
            accountType,
            accountId,
            revokedAt: null,
            recordStatus: RECORD_STATUS.ACTIVE,
          },
          { $set: { lastHeartbeatAt: at } },
          { returnDocument: 'after' },
        )
        .select(SAFE_DEVICE_FIELDS),
    );
    return this.normalizeOutput(doc);
  }

  async removeOwned(id, accountType, accountId, reason = 'removed_by_user') {
    const now = new Date();
    const doc = await this._applyTimeout(
      this.model
        .findOneAndUpdate(
          {
            _id: id,
            accountType,
            accountId,
            recordStatus: { $ne: RECORD_STATUS.DELETED },
          },
          {
            $set: {
              recordStatus: RECORD_STATUS.DELETED,
              revokedAt: now,
              revokedReason: reason,
              lastPushStatus: 'invalid',
            },
          },
          { returnDocument: 'after' },
        )
        .select(SAFE_DEVICE_FIELDS),
    );
    return this.normalizeOutput(doc);
  }

  async deleteDevice(id, reason, actorId = null) {
    const now = new Date();
    const doc = await this._applyTimeout(
      this.model
        .findOneAndUpdate(
          { _id: id, recordStatus: { $ne: RECORD_STATUS.DELETED } },
          {
            $set: {
              recordStatus: RECORD_STATUS.DELETED,
              revokedAt: now,
              revokedReason: reason,
              lastPushStatus: 'invalid',
              updatedBy: actorId,
            },
          },
          { returnDocument: 'after' },
        )
        .select(SAFE_DEVICE_FIELDS),
    );
    return this.normalizeOutput(doc);
  }

  async recordPushSuccess(id, at = new Date()) {
    const doc = await this._applyTimeout(
      this.model
        .findOneAndUpdate(
          { _id: id },
          {
            $set: {
              lastPushAt: at,
              lastPushStatus: 'sent',
              failureCount: 0,
            },
          },
          { returnDocument: 'after' },
        )
        .select(SAFE_DEVICE_FIELDS),
    );
    return this.normalizeOutput(doc);
  }

  async recordPushFailure(id, { invalid = false, reason = null, at = new Date() } = {}) {
    const $set = {
      lastPushAt: at,
      lastPushStatus: invalid ? 'invalid' : 'failed',
    };
    if (invalid) {
      $set.revokedAt = at;
      $set.revokedReason = reason ?? 'subscription_invalid';
    }
    const doc = await this._applyTimeout(
      this.model
        .findOneAndUpdate(
          { _id: id },
          { $set, $inc: { failureCount: 1 } },
          { returnDocument: 'after' },
        )
        .select(SAFE_DEVICE_FIELDS),
    );
    return this.normalizeOutput(doc);
  }

  async createCampaign(data, actorId = null) {
    const doc = await this.campaignModel.create({
      ...data,
      _id: UniqueNumberUtil.generateRaw(),
      createdBy: actorId,
      updatedBy: actorId,
    });
    return this.normalizeOutput(doc);
  }

  async updateCampaign(id, data, actorId = null) {
    const doc = await this._applyTimeout(
      this.campaignModel.findOneAndUpdate(
        { _id: id, recordStatus: { $ne: RECORD_STATUS.DELETED } },
        { $set: { ...data, updatedBy: actorId } },
        { returnDocument: 'after' },
      ),
    );
    return this.normalizeOutput(doc);
  }

  async findCampaignById(id) {
    const doc = await this._applyTimeout(
      this.campaignModel
        .findOne({ _id: id, recordStatus: { $ne: RECORD_STATUS.DELETED } })
        .lean(),
    );
    return this.normalizeOutput(doc);
  }

  async deleteCampaign(id, actorId = null) {
    const doc = await this._applyTimeout(
      this.campaignModel.findOneAndUpdate(
        { _id: id, recordStatus: { $ne: RECORD_STATUS.DELETED } },
        { $set: { recordStatus: RECORD_STATUS.DELETED, updatedBy: actorId } },
        { returnDocument: 'after' },
      ),
    );
    return this.normalizeOutput(doc);
  }

  async listCampaigns({ page = 1, limit = 20 } = {}) {
    const query = { recordStatus: { $ne: RECORD_STATUS.DELETED } };
    const skip = (page - 1) * limit;
    const [docs, total] = await Promise.all([
      this._applyTimeout(
        this.campaignModel
          .find(query)
          .sort({ createdAt: -1, _id: -1 })
          .skip(skip)
          .limit(limit)
          .lean(),
      ),
      this._applyTimeout(this.campaignModel.countDocuments(query)),
    ]);
    return {
      data: docs.map((doc) => this.normalizeOutput(doc)),
      pagination: paginationMeta(total, page, limit),
    };
  }

  async createDeliveries(items, actorId = null) {
    if (!items.length) return;
    const docs = items.map((item) => ({
      ...item,
      _id: UniqueNumberUtil.generateRaw(),
      createdBy: actorId,
      updatedBy: actorId,
    }));
    await this.deliveryModel.insertMany(docs, { ordered: false });
  }

  async listDeliveriesByCampaign(campaignId) {
    const docs = await this._applyTimeout(
      this.deliveryModel
        .find({ campaignId, recordStatus: { $ne: RECORD_STATUS.DELETED } })
        .sort({ createdAt: 1, _id: 1 })
        .lean(),
    );
    return docs.map((doc) => this.normalizeOutput(doc));
  }

  /**
   * Bandeja de avisos push de una cuenta: campañas con al menos una entrega
   * `sent` al titular/empleado, deduplicadas por campaña y con estado de
   * lectura compartido entre sus dispositivos.
   */
  async listInbox(actor, { page = 1, limit = 20 } = {}) {
    const skip = (page - 1) * limit;
    const [result] = await applyMongoTimeout(
      this.deliveryModel.aggregate([
        {
          $match: {
            accountType: actor.accountType,
            accountId: actor.accountId,
            status: 'sent',
            recordStatus: { $ne: RECORD_STATUS.DELETED },
          },
        },
        { $group: { _id: '$campaignId', sentAt: { $max: '$sentAt' } } },
        {
          $lookup: {
            from: 'foundation_push_campaigns',
            localField: '_id',
            foreignField: '_id',
            as: 'campaign',
          },
        },
        { $unwind: '$campaign' },
        { $match: { 'campaign.recordStatus': { $ne: RECORD_STATUS.DELETED } } },
        {
          $addFields: {
            deliveredAt: { $ifNull: ['$sentAt', '$campaign.createdAt'] },
          },
        },
        {
          $lookup: {
            from: 'foundation_push_reads',
            let: { campaignId: '$_id' },
            pipeline: [
              {
                $match: {
                  $expr: {
                    $and: [
                      { $eq: ['$campaignId', '$$campaignId'] },
                      { $eq: ['$accountType', actor.accountType] },
                      { $eq: ['$accountId', actor.accountId] },
                    ],
                  },
                },
              },
              { $limit: 1 },
            ],
            as: 'reads',
          },
        },
        { $addFields: { readState: { $arrayElemAt: ['$reads', 0] } } },
        {
          $addFields: {
            isDeleted: {
              $ne: [{ $ifNull: ['$readState.deletedAt', null] }, null],
            },
            isRead: {
              $ne: [{ $ifNull: ['$readState.readAt', null] }, null],
            },
          },
        },
        { $match: { isDeleted: false } },
        {
          $facet: {
            data: [
              { $sort: { deliveredAt: -1, _id: -1 } },
              { $skip: skip },
              { $limit: limit },
              {
                $project: {
                  _id: 0,
                  campaignId: '$_id',
                  title: '$campaign.title',
                  body: '$campaign.body',
                  url: '$campaign.url',
                  tag: '$campaign.tag',
                  sentAt: '$deliveredAt',
                  createdAt: '$campaign.createdAt',
                  isRead: 1,
                },
              },
            ],
            total: [{ $count: 'count' }],
            unread: [
              { $match: { isRead: false } },
              { $count: 'count' },
            ],
          },
        },
      ]),
      this.queryTimeoutMs,
    );

    return {
      data: result?.data ?? [],
      pagination: paginationMeta(result?.total?.[0]?.count ?? 0, page, limit),
      unread: result?.unread?.[0]?.count ?? 0,
    };
  }

  async hasSentDelivery(actor, campaignId) {
    const [deliveryExists, campaignExists] = await Promise.all([
      this._applyTimeout(
        this.deliveryModel.exists({
          campaignId,
          accountType: actor.accountType,
          accountId: actor.accountId,
          status: 'sent',
          recordStatus: { $ne: RECORD_STATUS.DELETED },
        }),
      ),
      this._applyTimeout(
        this.campaignModel.exists({
          _id: campaignId,
          recordStatus: { $ne: RECORD_STATUS.DELETED },
        }),
      ),
    ]);
    return Boolean(deliveryExists && campaignExists);
  }

  async markInboxRead(actor, campaignId, at = new Date()) {
    const doc = await this._applyTimeout(
      this.readModel.findOneAndUpdate(
        { accountType: actor.accountType, accountId: actor.accountId, campaignId },
        {
          $set: { readAt: at, recordStatus: RECORD_STATUS.ACTIVE },
          $setOnInsert: { _id: UniqueNumberUtil.generateRaw() },
        },
        { upsert: true, returnDocument: 'after' },
      ),
    );
    return this.normalizeOutput(doc);
  }

  async hideInboxItem(actor, campaignId, at = new Date()) {
    const doc = await this._applyTimeout(
      this.readModel.findOneAndUpdate(
        { accountType: actor.accountType, accountId: actor.accountId, campaignId },
        {
          $set: { deletedAt: at, recordStatus: RECORD_STATUS.ACTIVE },
          $setOnInsert: { _id: UniqueNumberUtil.generateRaw(), readAt: null },
        },
        { upsert: true, returnDocument: 'after' },
      ),
    );
    return this.normalizeOutput(doc);
  }

  async markAllInboxRead(actor, at = new Date()) {
    // `distinct` no está permitido con la API Version 1 estricta de MongoDB:
    // agrupamos la colección para obtener las campañas entregadas a la cuenta.
    const delivered = await applyMongoTimeout(
      this.deliveryModel.aggregate([
        {
          $match: {
            accountType: actor.accountType,
            accountId: actor.accountId,
            status: 'sent',
            recordStatus: { $ne: RECORD_STATUS.DELETED },
          },
        },
        { $group: { _id: '$campaignId' } },
      ]),
      this.queryTimeoutMs,
    );
    const campaignIds = delivered.map((doc) => doc._id);
    if (!campaignIds.length) return { updated: 0 };

    const operations = campaignIds.map((campaignId) => ({
      updateOne: {
        filter: { accountType: actor.accountType, accountId: actor.accountId, campaignId },
        update: {
          $set: { readAt: at, recordStatus: RECORD_STATUS.ACTIVE },
          $setOnInsert: { _id: UniqueNumberUtil.generateRaw() },
        },
        upsert: true,
      },
    }));
    await this.readModel.bulkWrite(operations, { ordered: false });
    return { updated: campaignIds.length };
  }
}

module.exports = { PushRepository };
