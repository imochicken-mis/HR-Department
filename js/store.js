// ===================================================================
// Keeps what was already fetched, so moving between tabs is instant.
// Held in memory only: gone on log out, page refresh or closing the tab.
// ===================================================================
const Store = {
  MAX_AGE: 60000,   // after 1 minute, check the server again (quietly, in the background)
  items: {},

  item(key) {
    return this.items[key] || (this.items[key] = { data: null, json: "", at: 0, pending: null, version: 0 });
  },
  peek(key) { return this.item(key).data; },
  isFresh(key) { return Date.now() - this.item(key).at < this.MAX_AGE; },

  // the data was changed: what we hold is old
  invalidate(...keys) {
    keys.forEach((key) => {
      const item = this.item(key);
      item.at = 0;
      item.pending = null;
      item.version++;
    });
  },

  // resolves to the same object as before when nothing changed on the server
  load(key, action, extra) {
    const item = this.item(key);
    if (item.pending) return item.pending;
    const version = item.version;
    const request = Api.call(action, extra)
      .then((data) => {
        if (item.version !== version) return this.load(key, action, extra);   // saved something meanwhile
        const json = JSON.stringify(data);
        if (json !== item.json) { item.data = data; item.json = json; }
        item.at = Date.now();
        return item.data;
      })
      .finally(() => { if (item.pending === request) item.pending = null; });
    item.pending = request;
    return request;
  },
};
