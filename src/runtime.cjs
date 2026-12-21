'use strict';
// Each solver worker binds a single immutable catalogue before loading the engine.
// Legacy Node callers and the browser keep the default offline data.
let current;
module.exports = {
  use(data) {
    if (current) throw Error('One season per engine process or worker');
    current = data;
  },
  get() { return current ??= require('./bookdata.js'); },
};
