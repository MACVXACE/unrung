/* Web Worker wrapper: message {id, fn, args} -> {id, result} or {id, error}. */
importScripts('engine.js');
self.onmessage = function (e) {
  var msg = e.data || {};
  try {
    if (!Object.prototype.hasOwnProperty.call(self.Unrung, msg.fn)) throw new Error('unknown function ' + msg.fn);
    self.postMessage({ id: msg.id, result: self.Unrung[msg.fn].apply(null, msg.args || []) });
  } catch (err) {
    self.postMessage({ id: msg.id, error: String(err && err.message || err) });
  }
};
