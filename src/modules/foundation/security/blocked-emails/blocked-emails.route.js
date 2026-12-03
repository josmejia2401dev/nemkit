const { express } = require('../../internal');
const { blockedEmailsController: c } = require('./blocked-emails.controller');
const router = express.Router();
router.get('/blocked-emails', c.listBlockedEmails.bind(c));
router.post('/blocked-emails', c.createBlockedEmail.bind(c));
router.patch('/blocked-emails/:id', c.updateBlockedEmail.bind(c));
router.delete('/blocked-emails/:id', c.deleteBlockedEmail.bind(c));
module.exports = router;
