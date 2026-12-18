'use strict';

const { express } = require('../internal');
const { pushController: c } = require('./push.controller');

/** Endpoints autenticados del dispositivo (cualquier cuenta de empresa/empleado). */
const tenantRouter = express.Router();
tenantRouter.get('/config', c.config.bind(c));
tenantRouter.post('/devices', c.register.bind(c));
tenantRouter.post('/devices/heartbeat', c.heartbeat.bind(c));
tenantRouter.get('/devices/me', c.listMine.bind(c));
tenantRouter.delete('/devices/:id', c.unregister.bind(c));
tenantRouter.get('/inbox', c.inbox.bind(c));
tenantRouter.post('/inbox/read-all', c.markAllInboxRead.bind(c));
tenantRouter.post('/inbox/:campaignId/read', c.markInboxRead.bind(c));
tenantRouter.delete('/inbox/:campaignId', c.deleteInboxItem.bind(c));

/** Endpoints de superadministrador (montados bajo requireSuperAdmin). */
const sysRouter = express.Router();
sysRouter.get('/devices', c.sysListDevices.bind(c));
sysRouter.get('/devices/:id', c.sysGetDevice.bind(c));
sysRouter.delete('/devices/:id', c.sysRevokeDevice.bind(c));
sysRouter.post('/send', c.sysSend.bind(c));
sysRouter.get('/campaigns', c.sysListCampaigns.bind(c));
sysRouter.get('/campaigns/:id', c.sysGetCampaign.bind(c));
sysRouter.delete('/campaigns/:id', c.sysDeleteCampaign.bind(c));

module.exports = { tenantRouter, sysRouter };
