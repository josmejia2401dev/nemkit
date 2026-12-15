'use strict';

const { MongoRepository, RECORD_STATUS } = require('../internal');
const CashWithdrawal = require('./cash-withdrawals.model');

class CashWithdrawalsRepository extends MongoRepository {
  constructor() {
    super(CashWithdrawal);
  }

  async summary(userId, from, to, { exclusive = false } = {}) {
    const match = {
      userId,
      recordStatus: RECORD_STATUS.ACTIVE,
      date: { $gte: from, [exclusive ? '$lt' : '$lte']: to },
    };
    const pipeline = [{
      $match: match,
    }, {
      $facet: {
        totals: [
          { $group: { _id: null, count: { $sum: 1 }, total: { $sum: '$amount' } } },
          { $project: { _id: 0, count: 1, total: 1 } },
        ],
        byReason: [
          { $group: { _id: '$reason', count: { $sum: 1 }, total: { $sum: '$amount' } } },
          { $sort: { total: -1 } },
        ],
      },
    }];
    const [result] = await this.model.aggregate(pipeline);
    return {
      totals: result?.totals?.[0] ?? { count: 0, total: 0 },
      byReason: result?.byReason ?? [],
    };
  }
}

module.exports = { CashWithdrawalsRepository };
