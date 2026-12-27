import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const script = readFileSync(new URL("../bom-achievements.js", import.meta.url), "utf8");
const summary = { available: true, next: { name: "Fixture award", remaining: 3 } };
const trophy = { key: "fixture", name: "Fixture award", unlockedAt: "2026-01-01T00:00:00Z",
  retrospective: true, threshold: 10, progress: 10, position: 1, collection: "test", inTotal: true };
const fullRoom = { available: true, collections: [{ key: "test", name: "Test collection" }],
  items: [trophy], ratings: 10, reviews: 0 };
const settle = async () => { for (let turn = 0; turn < 20; turn++) await Promise.resolve(); };

function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
}

function host() {
  return {
    listeners: new Map(),
    addEventListener(key, handler) {
      const handlers = this.listeners.get(key) || [];
      handlers.push(handler);
      this.listeners.set(key,handlers);
    },
    dispatchEvent(event) {
      for (const handler of this.listeners.get(event.type) || []) handler(event);
    }
  };
}

function element() {
  return {
    ...host(), dataset: {}, isConnected: true, hidden: true, innerHTML: "", open: false,
    replaceChildren() { this.innerHTML = ""; },
    querySelector() { return null; },
    showModal() { this.open = true; },
    close() { this.open = false; }
  };
}

function fixture(server, { notices = [], realtime, failSubscription = false } = {}) {
  const room = element();
  const teaser = element();
  const admin = element();
  const adminBody = element();
  const link = element();
  const showcase = element();
  const dialogs = [];
  admin.querySelector = () => adminBody;

  const document = {
    ...host(), hidden: false,
    getElementById: id => ({ bomTrophyRoom: room, bomTrophyTeaser: teaser, bomTrophyAdmin: admin })[id],
    createElement: () => Object.assign(element(), { setAttribute() {} }),
    body: { append(...children) { dialogs.push(...children); } },
    querySelector: () => dialogs.find(dialog => dialog.open),
    querySelectorAll: () => [link]
  };
  const navigator = { onLine: true };
  let nextTimer = 0;
  const intervals = new Map();
  const timeouts = new Map();
  const reads = [];
  let subscriptionAttempts = 0;
  const window = {
    ...host(), BOM_ACHIEVEMENT_REALTIME: realtime,
    setInterval(task,delay) { intervals.set(++nextTimer,{task,delay}); return nextTimer; },
    setTimeout(task,delay) { timeouts.set(++nextTimer,{task,delay}); return nextTimer; }
  };

  const client = {
    channel() {
      subscriptionAttempts += 1;
      const feed = {
        on(_event,_filter,handler) { this.handler = handler; return this; },
        subscribe(callback) {
          server.feeds.add(this);
          if (failSubscription) throw new Error("WebSocket setup failed");
          callback("SUBSCRIBED");
        }
      };
      return feed;
    },
    removeChannel(feed) { server.feeds.delete(feed); },
    from(table) {
      assert.equal(table,"bom_achievement_visibility");
      return { select: columns => {
        assert.equal(columns,"available,revision");
        return { abortSignal: signal => ({ maybeSingle() {
          reads.push(signal);
          return server.read ? server.read(signal) : Promise.resolve({ data: {...server.row} });
        } }) };
      } };
    },
    async rpc(name,args) {
      assert.ok(name==="bom_achievement_member" || name==="get_bom_achievement_showcase");
      if (name === "get_bom_achievement_showcase") return { data: [trophy] };
      if (!server.row.available) return { data: { available: false } };
      if (args.p_action === "summary") return { data: summary };
      if (args.p_action === "room") return { data: server.room ? await server.room : fullRoom };
      if (args.p_action === "notices") return { data: notices.splice(0) };
      throw new Error("Unexpected call " + args.p_action);
    }
  };
  const context = { window, document, navigator, AbortController, DOMException, Event,
    clearTimeout: i=>timeouts.delete(i),clearInterval: i=>intervals.delete(i) };
  vm.runInNewContext(script,context);
  const app = window.BOMAchievements;
  app.configure({
    client,
    openRoom: () => { room.hidden = false; },
    closeRoom: () => { room.hidden = true; },
    isRoomOpen: () => !room.hidden
  });

  return {
    app, room, teaser, link, showcase, celebration: dialogs[1], reads,
    get subscriptionAttempts() { return subscriptionAttempts; },
    pollDelays: () => [...intervals.values()].map(timer=>timer.delay),
    online(value) { navigator.onLine=value; window.dispatchEvent(new Event(value?"online":"offline")); },
    background(value) { document.hidden=value; document.dispatchEvent(new Event("visibilitychange")); },
    heartbeat() { for (const { task } of intervals.values()) task(); },
    expireStatus() { for (const { task,delay } of [...timeouts.values()]) if (delay===5000) task(); }
  };
}

function server() {
  return {
    feeds: new Set(),
    row: { available: true, revision: 1 },
    push(available) {
      this.row = { available, revision: this.row.revision+1 };
      for (const feed of this.feeds) feed.handler({ new: this.row });
    }
  };
}

test("the published configuration selects HTTP-only visibility", () => {
  const window = {};
  vm.runInNewContext(readFileSync(new URL("../config.js",import.meta.url),"utf8"),{ window });
  assert.equal(window.BOM_ACHIEVEMENT_REALTIME,false);
});

for (const realtime of [undefined,true]) {
  test(`${realtime ? "Realtime with HTTP fallback" : "Default HTTP-only"} clears content, celebrations, menus and showcases across sessions`, async () => {
    const backend = server();
    const alice = fixture(backend,{ realtime, notices: [trophy] });
    const aliceOtherTab = fixture(backend,{ realtime });
    const otherDevice = fixture(backend,{ realtime });
    const guest = fixture(backend,{ realtime });
    const clients = [alice,aliceOtherTab,otherDevice,guest];
    alice.app.sync("alice");
    aliceOtherTab.app.sync("alice");
    otherDevice.app.sync("bob");
    guest.app.addShowcase("alice",guest.showcase);
    await settle();
    assert.equal(alice.celebration.open,true);
    assert.match(alice.teaser.innerHTML,/Fixture award/);
    assert.match(guest.showcase.innerHTML,/Fixture award/);
    aliceOtherTab.app.openRoom();
    await settle();
    assert.match(aliceOtherTab.room.innerHTML,/Fixture award/);
    assert.equal(backend.feeds.size,realtime ? 4 : 0);
    backend.push(false);
    if (!realtime) for (const client of clients) client.heartbeat();
    await settle();
    for (const client of clients) {
      assert.equal(client.room.hidden,true);
      assert.equal(client.room.innerHTML,"");
      assert.equal(client.link.hidden,true);
      assert.equal(client.teaser.hidden,true);
      assert.equal(client.teaser.innerHTML,"");
      assert.equal(client.celebration.open,false);
      assert.equal(client.celebration.innerHTML,"");
    }
    assert.equal(guest.showcase.hidden,true);
    assert.equal(guest.showcase.innerHTML,"");
  });
}

test("backgrounded and offline views fail closed, then revalidate before showing any content", async () => {
  const backend = server();
  const tab = fixture(backend);
  tab.app.sync("alice");
  await settle();
  tab.app.openRoom();
  await settle();
  tab.background(true);
  assert.deepEqual(tab.pollDelays(),[]);
  assert.equal(tab.room.innerHTML,"");
  assert.equal(tab.link.hidden,true);
  // An asleep client can miss the database event entirely.
  backend.row = { available: false, revision: 2 };
  tab.background(false);
  await settle();
  assert.equal(tab.room.hidden,true);
  backend.push(true);
  tab.heartbeat();
  await settle();
  assert.equal(tab.teaser.hidden,false);
  tab.online(false);
  assert.deepEqual(tab.pollDelays(),[]);
  assert.equal(tab.teaser.innerHTML,"");
  backend.row = { available: false, revision: 4 };
  tab.online(true);
  await settle();
  assert.equal(tab.link.hidden,true);
  backend.push(true);
  tab.heartbeat();
  await settle();
  assert.equal(tab.link.hidden,false);
});

test("the fallback ignores stale responses and ends a hung visibility lease", async () => {
  const backend = server();
  const tab = fixture(backend,{ realtime: true });
  tab.app.sync("alice");
  await settle();
  assert.equal(tab.link.hidden,false);
  const old = deferred();
  backend.read = () => old.promise;
  tab.heartbeat();
  backend.push(false);
  old.resolve({data:{available:true,revision:1}});
  await settle();
  assert.equal(tab.link.hidden,true);
  delete backend.read;
  backend.push(true);
  await settle();
  assert.equal(tab.link.hidden,false);
  backend.read = () => new Promise(()=>{});
  tab.heartbeat();
  tab.expireStatus();
  assert.equal(tab.link.hidden,true);
  assert.equal(tab.teaser.innerHTML,"");
});

test("switching accounts cannot repaint an old room response or keep an old subscription", async () => {
  const backend = server();
  const tab = fixture(backend,{ realtime: true });
  tab.app.sync("alice");
  await settle();
  const response = deferred();
  backend.room = response.promise;
  tab.app.openRoom();
  tab.app.sync("bob");
  response.resolve(fullRoom);
  await settle();
  assert.equal(tab.room.innerHTML,"");
  assert.equal(backend.feeds.size,1);
  backend.push(false);
  assert.equal(tab.link.hidden,true);
  tab.app.sync("");
  assert.equal(backend.feeds.size,0);
});

test("HTTP-only polls once every 25 seconds, never overlaps requests and clears stale or stalled status", async () => {
  const backend = server();
  const tab = fixture(backend,{ realtime: "true" });
  tab.app.sync("alice");
  await settle();
  assert.deepEqual(tab.pollDelays(),[25000]);
  assert.equal(tab.subscriptionAttempts,0);
  const stale = deferred();
  backend.read = () => stale.promise;
  tab.heartbeat();
  tab.heartbeat();
  tab.app.sync("alice");
  assert.equal(tab.reads.length,2);
  stale.resolve({data:{available:true,revision:0}});
  await settle();
  assert.equal(tab.link.hidden,true);

  delete backend.read;
  tab.heartbeat();
  await settle();
  assert.equal(tab.link.hidden,false);
  backend.read = () => new Promise(()=>{});
  tab.heartbeat();
  tab.expireStatus();
  assert.equal(tab.reads.at(-1).aborted,true);
  assert.equal(tab.link.hidden,true);
  tab.app.sync("");
  assert.deepEqual(tab.pollDelays(),[]);
});

test("Realtime setup failure preserves the independent HTTP poll", async () => {
  const backend = server();
  const tab = fixture(backend,{ realtime: true, failSubscription: true });
  tab.app.sync("alice");
  await settle();
  assert.equal(tab.subscriptionAttempts,1);
  assert.equal(backend.feeds.size,0);
  assert.deepEqual(tab.pollDelays(),[25000]);
  assert.equal(tab.link.hidden,false);
  backend.push(false);
  tab.heartbeat();
  await settle();
  assert.equal(tab.link.hidden,true);
});
