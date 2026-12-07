#!/usr/bin/env python3
"""Relay for SimBox Interactive Monitor.

Each room code has its own last known monitor settings. Controllers send settings
and commands; the server passes them to every other device in the same room.
Nothing is written to disk.
"""
import asyncio
import json
import re
import time

import websockets

ROOM_RE = re.compile(r"^[A-Z0-9]{6,8}$")
MAX_ROOMS = 500
MAX_PER_ROOM = 12
MAX_CONNECTIONS = 1500
ROOM_TTL = 2 * 3600
connections = 0
MAX_STEPS = 25
rooms = {}  # code -> {"state": dict|None, "clients": {ws: role}, "touched": float}


def room(code):
    r = rooms.get(code)
    if r is None:
        if len(rooms) >= MAX_ROOMS:
            prune(0)
        if len(rooms) >= MAX_ROOMS:
            return None
        r = rooms[code] = {"state": None, "steps": [], "clients": {}, "touched": time.time()}
    r["touched"] = time.time()
    return r


async def send(ws, msg):
    try:
        await ws.send(json.dumps(msg))
    except Exception:
        pass


async def broadcast_peers(r):
    roles = list(r["clients"].values())
    msg = {"t": "peers", "monitors": roles.count("monitor"), "controllers": roles.count("controller")}
    await asyncio.gather(*(send(c, msg) for c in list(r["clients"])))


def prune(ttl):
    cutoff = time.time() - ttl
    for c in [c for c, r in rooms.items() if not r["clients"] and r["touched"] < cutoff]:
        rooms.pop(c, None)


async def handler(ws):
    global connections
    code, role, r = None, None, None
    if connections >= MAX_CONNECTIONS:
        await ws.close(1013, "busy")
        return
    connections += 1
    try:
        async for raw in ws:
            try:
                msg = json.loads(raw)
            except Exception:
                continue
            if not isinstance(msg, dict):
                continue
            t = msg.get("t")
            if t == "join" and r is None:
                c = str(msg.get("room", "")).upper()
                rl = msg.get("role")
                if not ROOM_RE.match(c) or rl not in ("monitor", "controller"):
                    await send(ws, {"t": "error", "m": "bad room"})
                    continue
                rm = room(c)
                if rm is None or len(rm["clients"]) >= MAX_PER_ROOM:
                    await send(ws, {"t": "error", "m": "busy"})
                    await ws.close(1013, "busy")
                    return
                code, role, r = c, rl, rm
                r["clients"][ws] = role
                await send(ws, {"t": "hello", "state": r["state"], "steps": r["steps"] if role == "controller" else []})
                await broadcast_peers(r)
            elif r is None:
                continue
            elif t == "state" and role == "controller" and isinstance(msg.get("s"), dict):
                r["state"] = msg["s"]
                r["touched"] = time.time()
                out = {"t": "state", "s": msg["s"], "instant": bool(msg.get("instant"))}
                await asyncio.gather(*(send(c, out) for c in list(r["clients"]) if c is not ws))
            elif t == "steps" and role == "controller" and isinstance(msg.get("steps"), list):
                clean = []
                for st in msg["steps"][:MAX_STEPS]:
                    if isinstance(st, dict) and isinstance(st.get("id"), str) and isinstance(st.get("s"), dict):
                        clean.append({"id": st["id"][:12], "name": str(st.get("name", "Step"))[:40], "s": st["s"]})
                r["steps"] = clean
                r["touched"] = time.time()
                out = {"t": "steps", "steps": clean}
                await asyncio.gather(*(send(c, out) for c, rl in list(r["clients"].items()) if c is not ws and rl == "controller"))
            elif t == "cmd" and role == "controller" and msg.get("c") in ("nibp", "silence"):
                out = {"t": "cmd", "c": msg["c"]}
                await asyncio.gather(*(send(c, out) for c in list(r["clients"]) if c is not ws))
    finally:
        connections -= 1
        if r is not None:
            r["clients"].pop(ws, None)
            await broadcast_peers(r)


async def cleanup():
    while True:
        await asyncio.sleep(300)
        prune(ROOM_TTL)


async def main():
    async with websockets.serve(handler, "0.0.0.0", 8000, max_size=512 * 1024, ping_interval=20):
        await cleanup()


if __name__ == "__main__":
    asyncio.run(main())
