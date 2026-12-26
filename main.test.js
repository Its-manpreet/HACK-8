// Run with: node --test
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "main.js"), "utf8");
const IDS = [
	"code", "load", "step", "run", "speed", "speed-number", "speed-value", "actual-speed", "msg",
	"screen", "regs", "mem", "display-mode", "segment-display", "segment-help", "register-display",
	"register-a", "register-a-value", "register-b", "register-b-value", "memory-format",
	"demo-program", "load-demo", "save-name", "save-code", "save-state", "saved-items",
	"load-saved", "delete-saved",
];

// Builds a fake page around main.js. `storage` and `cookies` can be preset.
function boot(program = "HLT", { storage = new Map(), cookies = new Map(), storageFull = false } = {}) {
	const elements = new Map(IDS.map((id) => [id, {
		value: "", textContent: "", innerHTML: "", dataset: {}, children: [],
		querySelectorAll: () => [],
		getContext: () => ({ fillRect() {} }),
		setAttribute(name, value) { this[name] = value; },
		replaceChildren(...children) { this.children = children; },
		appendChild(child) { this.children.push(child); },
	}]));
	const el = (id) => {
		assert.ok(elements.has(id), `unexpected element: ${id}`);
		return elements.get(id);
	};
	Object.assign(el("code"), { value: program });
	el("speed-number").value = "10";
	el("display-mode").value = "matrix";
	el("memory-format").value = "hex";

	const listeners = {};
	const document = {
		body: {},
		getElementById: el,
		get cookie() { return [...cookies].map(([k, v]) => `${k}=${v}`).join("; "); },
		set cookie(text) {
			const name = text.slice(0, text.indexOf("="));
			if (text.includes("max-age=0")) cookies.delete(name);
		},
	};
	let now = 0, pending = null;
	const context = vm.createContext({
		document,
		window: { addEventListener: (type, fn) => { listeners[type] = fn; } },
		localStorage: {
			getItem: (k) => storage.get(k) ?? null,
			setItem(k, v) {
				if (storageFull) throw new Error("quota");
				storage.set(k, v);
			},
		},
		Option: function (text, value) { return { text, value }; },
		performance: { now: () => now },
		requestAnimationFrame: (fn) => { pending = fn; return 1; },
		cancelAnimationFrame: () => { pending = null; },
	});
	vm.runInContext(source, context);
	const get = (expression) => vm.runInContext(expression, context);

	const key = (type, name, target = document.body) => {
		let prevented = false;
		listeners[type]({ key: name, target, preventDefault() { prevented = true; } });
		return prevented;
	};
	return {
		el, get, storage, cookies, key,
		click: (id) => el(id).onclick(),
		step(count = 1) { for (let i = 0; i < count; i++) el("step").onclick(); },
		runToHalt(limit = 5000) {
			for (let i = 0; i < limit && !get("cpu.halted"); i++) get("step()");
			assert.ok(get("cpu.halted"), "program did not halt");
		},
		frame(time) {
			const fn = pending;
			assert.ok(fn, "no animation frame pending");
			pending = null;
			now = time;
			fn(time);
		},
		cpu: () => ({ ...get("cpu") }),
		mem: (address) => get(`mem[${address}]`),
	};
}

test("arithmetic, logic and shifts give 8-bit results", () => {
	const cases = [
		["LDI 250\nADDI 10", 4],
		["LDI 0\nSUBI 1", 255],
		["LDI 5\nTAB\nLDI 7\nADD", 12],
		["LDI 3\nTAB\nLDI 1\nSUB", 254],
		["LDI 60\nTAB\nLDI 240\nNAND", 207],
		["LDI 15\nTAB\nLDI 240\nNOR", 0],
		["LDI 129\nSHL", 2],
		["LDI 129\nSHR", 64],
	];
	for (const [program, expected] of cases) {
		const t = boot(program);
		t.runToHalt();
		assert.equal(t.cpu().a, expected, program);
		assert.equal(t.cpu().z, expected === 0, program);
	}
});

test("memory instructions, including indexed addresses that wrap", () => {
	const t = boot("LDI 2\nTAB\nLDI 77\nSTX 199\nSTA 180\nLDI 0\nLDX 199\nLDB 180");
	t.runToHalt();
	assert.equal(t.mem(201), 77);
	assert.equal(t.cpu().a, 77);
	assert.equal(t.cpu().b, 77);

	const wrap = boot("LDI 1\nTAB\nLDI 9\nSTX 255");
	wrap.step(4);
	assert.equal(wrap.mem(0), 9);
});

test("INCB and DECB default to 1 and set Z from B", () => {
	const t = boot("LDI 5\nDECB\nINCB");
	t.step(2);
	assert.equal(t.cpu().b, 255);
	assert.equal(t.cpu().z, false);
	t.step();
	assert.equal(t.cpu().b, 0);
	assert.equal(t.cpu().z, true);
});

test("a labelled loop fills the whole screen and stops", () => {
	const t = boot("LDI 0\nTAB\n:fill\nLDI 224\nSTX 192\nINCB\nLDI 64\nSUB\nJNZ fill\nHLT");
	t.runToHalt();
	for (let address = 192; address < 256; address++) assert.equal(t.mem(address), 224);
});

test("rainbow demo selects the matrix and sweeps through pixels", () => {
	const t = boot();
	t.el("demo-program").value = "rainbow-sweep";
	t.click("load-demo");
	assert.equal(t.el("display-mode").value, "matrix");
	assert.match(t.el("code").value, /STX 192\s+; write color to pixel \(192 \+ B\)/);

	t.step(16);
	assert.equal(t.mem(192), 0);
	assert.equal(t.mem(193), 3);
	assert.equal(t.mem(181), 3);
});

test("segment spinner demo selects the 7-segment display and lights segment A", () => {
	const t = boot();
	t.el("demo-program").value = "segment-spinner";
	t.click("load-demo");
	assert.equal(t.el("display-mode").value, "seven-segment");

	t.step(2);
	const first = t.el("segment-display").innerHTML.split("</svg>")[0];
	assert.match(first, /class="segment on" data-segment="A"/);
	assert.doesNotMatch(first, /class="segment on" data-segment="B"/);
});

test("JZ, JNZ, forward labels, hex targets and jumping to the end", () => {
	const t = boot("LDI 0\nJZ skip\nLDI 99\n:skip\nJNZ 0x0\nJMP end\nLDI 99\n:end");
	t.runToHalt();
	assert.equal(t.cpu().a, 0);
});

test("assembler rejects bad source and halts the CPU", () => {
	const cases = [
		["FOO", /unknown instruction/],
		["LDI 256", /0 to 255/],
		["LDI 1 2", /too many values/],
		["HLT 1", /too many values/],
		["JMP", /needs a value/],
		["JMP nowhere", /unknown label/],
		["JMP 1", /jump target/],
		[":a\n:a", /duplicate label/],
		[":a INCB", /own line/],
		["HLT\n".repeat(96), /too long/],
	];
	for (const [program, message] of cases) {
		const t = boot(program);
		assert.match(t.el("msg").textContent, message, program);
		assert.equal(t.cpu().halted, true, program);
	}
});

test("comments, lower case and number bases are accepted", () => {
	const t = boot("; title\n  ldi 0x10   ; hex\naddi 0b11");
	t.runToHalt();
	assert.equal(t.cpu().a, 19);
});

test("stack: PUSH, PUSH 0, POP order and subroutines", () => {
	const t = boot("LDI 7\nPUSH\nPUSH 0\nPOP\nPOP");
	t.step(4);
	assert.equal(t.cpu().a, 0);
	t.step();
	assert.equal(t.cpu().a, 7);
	assert.equal(t.cpu().sc, 190);

	const sub = boot("CALL one\nSTA 192\nHLT\n:one\nCALL two\nRET\n:two\nLDI 5\nRET");
	sub.runToHalt();
	assert.equal(sub.mem(192), 5);
	assert.equal(sub.cpu().sc, 190);
});

test("stack underflow and overflow halt with a message", () => {
	for (const program of ["POP", "RET"]) {
		const t = boot(program);
		t.runToHalt();
		assert.match(t.el("msg").textContent, /Stack is empty/);
	}
	const t = boot(":loop\nPUSH 9\nJMP loop");
	t.runToHalt();
	assert.match(t.el("msg").textContent, /overflow/);
	assert.equal(t.mem(0), t.get('OPS.indexOf("PUSHI")'), "program was overwritten");
});

test("an unknown opcode halts", () => {
	const t = boot();
	t.get("mem[0] = 200");
	t.step();
	assert.match(t.el("msg").textContent, /Unknown opcode 200/);
});

test("keys are delivered in order, one per read of address 190", () => {
	const t = boot("LDA 190\nLDB 190\nLDA 190");
	t.key("keydown", "A");
	t.key("keydown", "ArrowUp");
	assert.equal(t.mem(191), 0x80 | 0x40 | 0x02);
	t.step();
	assert.equal(t.cpu().a, 65);
	t.step();
	assert.equal(t.cpu().b, 128);
	t.step();
	assert.equal(t.cpu().a, 0);
	t.key("keyup", "ArrowUp");
	t.key("keyup", "A");
	assert.equal(t.mem(191), 0);
});

test("typing in a field is ignored, and keys are blocked only while running", () => {
	const t = boot(":l\nJMP l");
	t.key("keydown", "x", { tagName: "TEXTAREA" });
	assert.equal(t.mem(190), 0);
	assert.equal(t.key("keydown", " "), false);
	t.click("run");
	assert.equal(t.key("keydown", "ArrowDown"), true);
});

test("running executes the right number of steps and reports speed", () => {
	const t = boot(":l\nINCB\nJMP l");
	t.click("run");
	for (let time = 100; time <= 1000; time += 100) t.frame(time);
	assert.equal(t.cpu().b, 5); // 10 steps/s for 1 s, half of them INCB
	assert.equal(t.el("actual-speed").textContent, "10 steps/s");
	t.click("run");
	assert.equal(t.el("actual-speed").textContent, "Stopped");
	assert.equal(t.get("frame"), null);
});

test("invalid speeds are rejected", () => {
	const t = boot();
	for (const bad of ["0", "1.5", "1000001"]) {
		t.el("speed-number").value = bad;
		t.el("speed-number").onchange();
		assert.equal(t.get("speed"), 10, bad);
		assert.match(t.el("msg").textContent, /whole-number speed/);
	}
});

test("state save and restore, then delete", () => {
	const t = boot("LDI 42\nPUSH\nSTA 192\nHLT");
	t.step(3);
	t.el("save-name").value = "Snap";
	t.click("save-state");
	const before = t.cpu();
	t.click("load");
	t.click("load-saved");
	assert.deepEqual(t.cpu(), before);
	assert.equal(t.mem(192), 42);
	assert.equal(t.mem(189), 42);
	t.click("delete-saved");
	assert.equal(t.storage.get("tinyComputerSaves"), "[]");
});

test("corrupt states and full storage are reported", () => {
	const bad = [{ id: "x", name: "Bad", type: "state", code: "HLT", memory: [] }];
	const t = boot("HLT", { storage: new Map([["tinyComputerSaves", JSON.stringify(bad)]]) });
	t.el("saved-items").value = "x";
	t.click("load-saved");
	assert.match(t.el("msg").textContent, /invalid data/);

	const full = boot("HLT", { storageFull: true });
	full.el("save-name").value = "A";
	full.click("save-code");
	assert.match(full.el("msg").textContent, /would not store/);
});

test("old cookie saves move to localStorage", () => {
	const enc = (value) => encodeURIComponent(JSON.stringify(value));
	const t = boot("HLT", { cookies: new Map([
		["tinyComputerSaves", enc([{ id: "abc" }])],
		["tinyComputerSave_abc", enc({ name: "Old", code: "LDI 1" })],
	]) });
	assert.equal(JSON.parse(t.storage.get("tinyComputerSaves"))[0].code, "LDI 1");
	assert.equal(t.cookies.size, 0);
});

test("seven-segment display lights the right segments", () => {
	const t = boot("LDI 42\nSTA 192");
	t.el("display-mode").value = "seven-segment";
	t.step(2);
	const first = t.el("segment-display").innerHTML.split("</svg>")[0];
	const lit = [...first.matchAll(/segment on" data-segment="(\w+)"/g)].map((m) => m[1]);
	assert.deepEqual(lit, ["B", "D", "F"]);
});

// Known bug: a 95-instruction program ends right before the key byte,
// so running off the end executes the last key instead of halting.
test("a full-length program halts at its end even after a key press", () => {
	const t = boot("LDI 1\n".repeat(95));
	t.key("keydown", "A");
	t.runToHalt();
});