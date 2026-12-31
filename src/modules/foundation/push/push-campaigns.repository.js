'use strict';

const {
  MongoRepository,
  RECORD_STATUS,
  UniqueNumberUtil,
  applyMongoTimeout,
} = require('../internal');
const { PushCampaign, PushDelivery, PushRead } = require('./push.model');
const { paginationMeta } = require('./push.repository');

/** Campañas, entregas y bandeja de avisos push (agregado distinto al dispositivo). */
class PushCampaignsRepository extends MongoRepository {
  constructor() {
    super(PushCampaign);
    this.campaignModel = PushCampaign;
    this.deliveryModel = PushDelivery;
    this.readModel = PushRead;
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

module.exports = { PushCampaignsRepository };
