const Notification = require('../models/Notification');
const { emitToUser } = require('./realtimeBus');

async function createNotification({ recipientId, title, message, type = 'RESPONSE_RECEIVED', link = '' }) {
  try {
    const doc = await Notification.create({
      recipientId,
      title,
      message,
      type,
      link,
      isRead: false
    });
    emitToUser(recipientId, 'notification:new', doc);
    return doc;
  } catch (err) {
    console.error('Error creating notification:', err);
    return null;
  }
}

module.exports = {
  createNotification
};
