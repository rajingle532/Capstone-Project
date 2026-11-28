const express = require('express');
const Notification = require('../models/Notification');
const { authenticateToken } = require('../middleware/auth');

const router = express.Router();

/**
 * Get user notifications and unread count
 */
router.get('/user/:userId', authenticateToken, async (req, res) => {
  try {
    if (req.user.role !== 'ADMIN' && req.user._id.toString() !== req.params.userId) {
      return res.status(403).json({ message: 'Unauthorized notifications access.' });
    }

    const notifications = await Notification.find({ recipientId: req.params.userId })
      .sort({ createdAt: -1 })
      .limit(30);

    const unreadCount = await Notification.countDocuments({
      recipientId: req.params.userId,
      isRead: false
    });

    res.json({
      unreadCount,
      notifications
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * Mark a single notification as read
 */
router.put('/:id/read', authenticateToken, async (req, res) => {
  try {
    const existing = await Notification.findById(req.params.id);
    if (!existing) return res.status(404).json({ message: 'Notification not found' });

    if (req.user.role !== 'ADMIN' && existing.recipientId.toString() !== req.user._id.toString()) {
      return res.status(403).json({ message: 'Unauthorized notification update.' });
    }

    existing.isRead = true;
    await existing.save();
    res.json(existing);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * Mark all notifications for a user as read
 */
router.put('/user/:userId/read-all', authenticateToken, async (req, res) => {
  try {
    if (req.user.role !== 'ADMIN' && req.user._id.toString() !== req.params.userId) {
      return res.status(403).json({ message: 'Unauthorized notification update.' });
    }

    await Notification.updateMany(
      { recipientId: req.params.userId, isRead: false },
      { $set: { isRead: true } }
    );
    res.json({ message: 'All notifications marked as read' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
