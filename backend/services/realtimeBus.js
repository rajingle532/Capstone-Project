let ioInstance = null;

function init(io) {
  ioInstance = io;
}

function emitToUser(userId, event, payload) {
  if (!ioInstance || !userId) return;
  ioInstance.to(`user:${userId.toString()}`).emit(event, payload);
}

function emitToRole(role, event, payload) {
  if (!ioInstance || !role) return;
  ioInstance.to(`role:${role}`).emit(event, payload);
}

function emitToRoom(roomId, event, payload) {
  if (!ioInstance || !roomId) return;
  ioInstance.to(roomId.toString()).emit(event, payload);
}

function emitBroadcast(event, payload) {
  if (!ioInstance) return;
  ioInstance.emit(event, payload);
}

module.exports = {
  init,
  emitToUser,
  emitToRole,
  emitToRoom,
  emitBroadcast
};
