'use strict';

const { express } = require('../internal');
const { contactsController: c } = require('./contacts.controller');
const { requireCompanyMember } = require('../middlewares/users.middleware');

const router = express.Router();

router.use(requireCompanyMember);

router.get('/', c.list.bind(c));
router.get('/options', c.options.bind(c));

module.exports = router;
