const { express } = require('../../internal');
const { securityExceptionsController: c } = require('./security-exceptions.controller');
const router = express.Router();
router.get('/exceptions', c.listExceptions.bind(c));
router.post('/exceptions', c.createException.bind(c));
router.patch('/exceptions/:id', c.updateException.bind(c));
router.delete('/exceptions/:id', c.deleteException.bind(c));
module.exports = router;
