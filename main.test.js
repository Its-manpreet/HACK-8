const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "main.js"), "utf8");

function createEmulator(program, { cookiesEnabled = true } = {}) {
	const elements = new Map();
	const defaults = {
		"memory-size": "256",
		"display-mode": "matrix",
		"memory-format": "hex",
		"demo-program": "display-value",
		"speed": "10",
		"speed-number": "10",
	};
	for (const id of [
		"code", "load", "step", "run", "speed", "speed-number", "speed-value", "msg", "screen", "regs", "mem",
		"display-mode", "segment-display", "segment-help", "register-display", "register-a", "register-a-value",
		"register-b", "register-b-value", "memory-size", "memory-format", "demo-program",
		"load-demo", "save-name", "save-code", "save-state", "saved-items", "load-saved", "delete-saved",
	]) {
		elements.set(id, {
			value: defaults[id] || "",
			textContent: "",
			innerHTML: "",
			dataset: {},
			children: [],
			querySelectorAll() {
				return [];
			},
			replaceChildren(...children) {
				this.children = children;
			},
			appendChild(child) {
				this.children.push(child);
			},
			setAttribute(name, value) {
				this[name] = value;
			},
		});
	}
	elements.get("code").value = program;
	elements.get("speed").max = "20";
	elements.get("screen").getContext = () => ({ fillRect() {} });

	const cookies = new Map();
	let timeoutId = 0;
	const timeoutDelays = [];
	const document = {
		getElementById(id) {
			const element = elements.get(id);
			if (!element) throw new Error(`Unexpected element: ${id}`);
			return element;
		},
		createElement(tagName) {
			return { tagName, value: "", textContent: "" };
		},
	};
	Object.defineProperty(document, "cookie", {
		get() {
			return [...cookies].map(([name, value]) => `${name}=${value}`).join("; ");
		},
		set(cookie) {
			if (!cookiesEnabled) return;
			const [pair, ...attributes] = cookie.split(";");
			const separator = pair.indexOf("=");
			const name = pair.slice(0, separator);
			const value = pair.slice(separator + 1);
			if (attributes.some((attribute) => attribute.trim() === "max-age=0")) cookies.delete(name);
			else cookies.set(name, value);
		},
	});
	const context = vm.createContext({
		document,
		setTimeout(callback, delay) {
			timeoutDelays.push({ callback, delay });
			return ++timeoutId;
		},
		clearTimeout() {},
	});
	vm.runInContext(source, context, { filename: "main.js" });

	const evaluate = (expression) => vm.runInContext(expression, context);
	return {
		step() {
			elements.get("step").onclick();
		},
		steps(count) {
			for (let i = 0; i < count; i++) this.step();
		},
		state() {
			return {
				a: evaluate("cpu.a"),
				b: evaluate("cpu.b"),
				pc: evaluate("cpu.pc"),
				z: evaluate("cpu.z"),
				halted: evaluate("cpu.halted"),
			};
		},
		memoryAt(address) {
			return evaluate(`mem[${address}]`);
		},
		memorySize() {
			return evaluate("mem.length");
		},
		speed() {
			return evaluate("speed");
		},
		isRunning() {
			return evaluate("timer !== null");
		},
		lastTimeoutDelay() {
			return timeoutDelays.at(-1)?.delay;
		},
		setMemory(address, value) {
			evaluate(`mem[${address}] = ${value}`);
		},
		element(id) {
			return elements.get(id);
		},
	};
}

test("HLT halts the CPU", () => {
	const cpu = createEmulator("HLT");
	cpu.step();
	assert.equal(cpu.state().halted, true);
	assert.equal(cpu.state().pc, 2);
	cpu.step();
	assert.equal(cpu.state().pc, 2);
});

test("LDI loads an immediate value into A and updates the zero flag", () => {
	const cpu = createEmulator("LDI 42\nLDI 0");
	cpu.step();
	assert.equal(cpu.state().a, 42);
	assert.equal(cpu.state().z, false);
	cpu.step();
	assert.equal(cpu.state().a, 0);
	assert.equal(cpu.state().z, true);
});

test("LDB loads B from memory", () => {
	const cpu = createEmulator("LDB 40");
	cpu.setMemory(40, 23);
	cpu.step();
	assert.equal(cpu.state().b, 23);
});

test("LDA loads A from memory", () => {
	const cpu = createEmulator("LDA 40");
	cpu.setMemory(40, 23);
	cpu.step();
	assert.equal(cpu.state().a, 23);
});

test("STA stores A in memory", () => {
	const cpu = createEmulator("LDI 23\nSTA 40");
	cpu.steps(2);
	assert.equal(cpu.memoryAt(40), 23);
});

test("ADD adds B to A", () => {
	const cpu = createEmulator("LDI 5\nTAB\nLDI 7\nADD");
	cpu.steps(4);
	assert.equal(cpu.state().a, 12);
	assert.equal(cpu.state().b, 5);
});

test("SUB subtracts B from A", () => {
	const cpu = createEmulator("LDI 3\nTAB\nLDI 10\nSUB");
	cpu.steps(4);
	assert.equal(cpu.state().a, 7);
});

test("ADDI adds an immediate value to A", () => {
	const cpu = createEmulator("LDI 4\nADDI 3");
	cpu.steps(2);
	assert.equal(cpu.state().a, 7);
});

test("SUBI subtracts an immediate value from A", () => {
	const cpu = createEmulator("LDI 7\nSUBI 3");
	cpu.steps(2);
	assert.equal(cpu.state().a, 4);
});

test("TAB copies A into B", () => {
	const cpu = createEmulator("LDI 42\nTAB");
	cpu.steps(2);
	assert.equal(cpu.state().b, 42);
});

test("JMP sets the program counter to its target", () => {
	const cpu = createEmulator("JMP 4\nLDI 99\nLDI 42");
	cpu.steps(2);
	assert.equal(cpu.state().a, 42);
	assert.equal(cpu.state().pc, 6);
});

test("JZ jumps when A is zero", () => {
	const cpu = createEmulator("LDI 0\nJZ 8\nLDI 99\nHLT\nLDI 42");
	cpu.steps(3);
	assert.equal(cpu.state().a, 42);
	assert.equal(cpu.state().pc, 10);
});

test("JZ does not jump when A is nonzero", () => {
	const cpu = createEmulator("LDI 1\nJZ 8");
	cpu.steps(2);
	assert.equal(cpu.state().pc, 4);
});

test("JNZ jumps when A is nonzero", () => {
	const cpu = createEmulator("LDI 1\nJNZ 8\nLDI 99\nHLT\nLDI 42");
	cpu.steps(3);
	assert.equal(cpu.state().a, 42);
	assert.equal(cpu.state().pc, 10);
});

test("JNZ does not jump when A is zero", () => {
	const cpu = createEmulator("LDI 0\nJNZ 8");
	cpu.steps(2);
	assert.equal(cpu.state().pc, 4);
});

test("STX stores A at the address B plus the operand, wrapping at 256", () => {
	const cpu = createEmulator("LDI 1\nTAB\nLDI 77\nSTX 255");
	cpu.steps(4);
	assert.equal(cpu.memoryAt(0), 77);
});

test("LDX loads A from the address B plus the operand, wrapping at 256", () => {
	const cpu = createEmulator("LDI 1\nTAB\nLDX 255");
	cpu.steps(2);
	cpu.setMemory(0, 42);
	cpu.step();
	assert.equal(cpu.state().a, 42);
});

test("INCB increments B and wraps at 256", () => {
	const cpu = createEmulator("INCB 255\nINCB 2\nINCB");
	cpu.steps(3);
	assert.equal(cpu.state().b, 1);
});

test("DECB decrements B and wraps at zero", () => {
	const cpu = createEmulator("DECB 3");
	cpu.step();
	assert.equal(cpu.state().b, 253);
});

test("SWP swaps A and B", () => {
	const cpu = createEmulator("LDI 3\nTAB\nLDI 5\nSWP");
	cpu.steps(4);
	assert.equal(cpu.state().a, 3);
	assert.equal(cpu.state().b, 5);
});

test("NAND stores the 8-bit bitwise NAND in A", () => {
	const cpu = createEmulator("LDI 60\nTAB\nLDI 240\nNAND");
	cpu.steps(4);
	assert.equal(cpu.state().a, 207);
});

test("NOR stores the 8-bit bitwise NOR in A", () => {
	const cpu = createEmulator("LDI 15\nTAB\nLDI 240\nNOR");
	cpu.steps(4);
	assert.equal(cpu.state().a, 0);
	assert.equal(cpu.state().z, true);
});

test("SHR shifts A right by one bit", () => {
	const cpu = createEmulator("LDI 129\nSHR");
	cpu.steps(2);
	assert.equal(cpu.state().a, 64);
});

test("SHL shifts A left by one bit and discards overflow", () => {
	const cpu = createEmulator("LDI 129\nSHL");
	cpu.steps(2);
	assert.equal(cpu.state().a, 2);
});

test("7-segment mode renders each of the seven memory bits as its own segment", () => {
	const cpu = createEmulator("LDI 42\nSTA 192\nHLT");
	const segments = ["A", "B", "C", "D", "E", "F", "G"];
	cpu.element("display-mode").value = "seven-segment";
	cpu.element("display-mode").onchange();
	cpu.steps(2);
	assert.equal(cpu.element("screen").hidden, true);
	assert.equal(cpu.element("segment-display").hidden, false);
	assert.equal((cpu.element("segment-display").innerHTML.match(/<svg/g) || []).length, 64);
	const programGlyph = cpu.element("segment-display").innerHTML.split("</svg>")[0];
	const programSegments = [...programGlyph.matchAll(/class="segment on" data-segment="([^"]+)"/g)]
		.map((match) => match[1]);
	assert.deepEqual(programSegments, ["B", "D", "F"]);
	for (let bit = 0; bit < segments.length; bit++) {
		cpu.setMemory(192, 1 << bit);
		cpu.element("display-mode").onchange();
		const firstGlyph = cpu.element("segment-display").innerHTML.split("</svg>")[0];
		const litSegments = [...firstGlyph.matchAll(/class="segment on" data-segment="([^"]+)"/g)]
			.map((match) => match[1]);
		assert.deepEqual(litSegments, [segments[bit]]);
	}

	cpu.element("display-mode").value = "registers";
	cpu.element("display-mode").onchange();
	assert.equal(cpu.element("register-display").hidden, false);
	assert.equal(cpu.element("register-a-value").textContent, "42");
});

test("8-segment mode maps bit 7 to the decimal point", () => {
	const cpu = createEmulator("HLT");
	cpu.setMemory(192, 0x80);
	cpu.element("display-mode").value = "eight-segment";
	cpu.element("display-mode").onchange();

	const firstGlyph = cpu.element("segment-display").innerHTML.split("</svg>")[0];
	assert.match(firstGlyph, /<circle class="segment on" data-segment="DP"/);
	assert.doesNotMatch(firstGlyph, /class="segment on" data-segment="[A-G]"/);
	assert.match(cpu.element("segment-help").textContent, /bit 7=decimal point/);
});

test("16-segment mode maps all sixteen bits across two display bytes", () => {
	const cpu = createEmulator("HLT");
	const segments = ["A1", "A2", "B", "C", "D2", "D1", "E", "F", "G1", "G2", "H", "I", "J", "K", "L", "M"];
	cpu.element("display-mode").value = "sixteen-segment";
	cpu.element("display-mode").onchange();
	assert.equal((cpu.element("segment-display").innerHTML.match(/<svg/g) || []).length, 32);

	for (let bit = 0; bit < segments.length; bit++) {
		cpu.setMemory(192, bit < 8 ? 1 << bit : 0);
		cpu.setMemory(193, bit >= 8 ? 1 << (bit - 8) : 0);
		cpu.element("display-mode").onchange();
		const firstGlyph = cpu.element("segment-display").innerHTML.split("</svg>")[0];
		const litSegments = [...firstGlyph.matchAll(/class="segment on" data-segment="([^"]+)"/g)]
			.map((match) => match[1]);
		assert.deepEqual(litSegments, [segments[bit]]);
	}
	assert.match(cpu.element("segment-help").textContent, /low byte at 192\+2n and high byte at 192\+2n\+1/);
});

test("segment displays follow the final 64 bytes when memory is resized", () => {
	const cpu = createEmulator("HLT");
	cpu.element("display-mode").value = "sixteen-segment";
	cpu.element("display-mode").onchange();
	cpu.setMemory(64, 1);
	cpu.setMemory(65, 128);
	cpu.element("memory-size").value = "128";
	cpu.element("memory-size").onchange();

	const firstGlyph = cpu.element("segment-display").innerHTML.split("</svg>")[0];
	assert.match(cpu.element("segment-display")["aria-label"], /addresses 64-127/);
	assert.match(firstGlyph, /class="segment on" data-segment="A1"/);
	assert.match(firstGlyph, /class="segment on" data-segment="M"/);
});

test("memory resizing preserves shared cells and moves the display region", () => {
	const cpu = createEmulator("LDI 7");
	cpu.setMemory(100, 23);
	cpu.setMemory(200, 45);
	cpu.element("memory-size").value = "128";
	cpu.element("memory-size").onchange();

	assert.equal(cpu.memorySize(), 128);
	assert.equal(cpu.memoryAt(100), 23);
	assert.equal(cpu.memoryAt(200), undefined);
	assert.equal((cpu.element("mem").innerHTML.match(/<input/g) || []).length, 128);
	assert.match(cpu.element("msg").textContent, /Bytes above 127 were discarded/);
});

test("custom speed can exceed the slider limit and reschedules active execution", () => {
	const cpu = createEmulator("JMP 0");
	cpu.element("run").onclick();
	assert.equal(cpu.lastTimeoutDelay(), 100);

	cpu.element("speed-number").value = "125";
	cpu.element("speed-number").onchange();
	assert.equal(cpu.speed(), 125);
	assert.equal(cpu.element("speed").value, "20");
	assert.equal(cpu.element("speed-value").textContent, "125 steps/s");
	assert.equal(cpu.lastTimeoutDelay(), 8);
});

test("custom speed rejects values outside 1 to 1000 steps/s", () => {
	const cpu = createEmulator("HLT");
	cpu.element("speed-number").value = "1001";
	cpu.element("speed-number").onchange();
	assert.equal(cpu.speed(), 10);
	assert.equal(cpu.element("speed-number").value, "10");
	assert.match(cpu.element("msg").textContent, /1 to 1000 steps\/s/);
});

test("quick speed slider synchronizes the custom speed field", () => {
	const cpu = createEmulator("HLT");
	cpu.element("speed").value = "17";
	cpu.element("speed").oninput();
	assert.equal(cpu.speed(), 17);
	assert.equal(cpu.element("speed-number").value, "17");
	assert.equal(cpu.element("speed-value").textContent, "17 steps/s");
});

test("assembler rejects program addresses outside configured memory", () => {
	const cpu = createEmulator("STA 192");
	cpu.element("memory-size").value = "128";
	cpu.element("memory-size").onchange();
	cpu.element("load").onclick();
	assert.match(cpu.element("msg").textContent, /address must be below 128/);
	assert.equal(cpu.state().halted, true);
});

test("memory cells render as hex, integers, or instruction mnemonics", () => {
	const cpu = createEmulator("LDI 42\nHLT");
	assert.match(cpu.element("mem").innerHTML, /value="01"/);

	cpu.element("memory-format").value = "decimal";
	cpu.element("memory-format").onchange();
	assert.match(cpu.element("mem").innerHTML, /value="1"/);

	cpu.element("memory-format").value = "opcode";
	cpu.element("memory-format").onchange();
	assert.match(cpu.element("mem").innerHTML, /value="LDI"/);
	assert.match(cpu.element("mem").innerHTML, /value="2a"/);
});

test("memory edits update bytes and displays immediately", () => {
	const cpu = createEmulator("HLT");
	cpu.element("display-mode").value = "seven-segment";
	cpu.element("display-mode").onchange();
	cpu.element("run").onclick();
	const cell = { value: "2a", dataset: { address: "192", opcode: "false", renderedValue: "00" } };
	cpu.element("mem").oninput({ target: cell, type: "input" });

	assert.equal(cpu.isRunning(), true);
	assert.equal(cpu.memoryAt(192), 42);
	assert.match(cpu.element("segment-display").innerHTML.split("</svg>")[0], /class="segment on" data-segment="B"/);
	assert.match(cpu.element("msg").textContent, /Memory address 192 set to 2a/);

	cpu.element("mem").onchange({ target: cell, type: "change" });
	cpu.element("memory-format").value = "decimal";
	cpu.element("memory-format").onchange();
	cell.value = "100";
	cpu.element("mem").oninput({ target: cell, type: "input" });
	assert.equal(cpu.memoryAt(192), 100);
	assert.match(cpu.element("segment-display").innerHTML.split("</svg>")[0], /class="segment on" data-segment="G"/);
});

test("opcode memory cells accept instruction mnemonics", () => {
	const cpu = createEmulator("LDI 42\nHLT");
	cpu.element("memory-format").value = "opcode";
	cpu.element("memory-format").onchange();
	const cell = { value: "SHL", dataset: { address: "0", opcode: "true" } };
	cpu.element("mem").oninput({ target: cell, type: "input" });
	assert.equal(cpu.memoryAt(0), 21);
});

test("invalid memory edits leave the byte unchanged and report the expected format", () => {
	const cpu = createEmulator("HLT");
	const cell = { value: "100", dataset: { address: "192", opcode: "false" } };
	cpu.element("mem").oninput({ target: cell, type: "input" });
	assert.equal(cpu.memoryAt(192), 0);
	assert.match(cpu.element("msg").textContent, /hexadecimal or a valid opcode mnemonic/);
});

test("demo programs use the configured display-memory address", () => {
	const cpu = createEmulator("HLT");
	cpu.element("memory-size").value = "128";
	cpu.element("memory-size").onchange();
	cpu.element("demo-program").value = "color-swatch";
	cpu.element("load-demo").onclick();
	cpu.steps(2);
	assert.match(cpu.element("code").value, /STA 64/);
	assert.equal(cpu.memoryAt(64), 255);
	assert.equal(cpu.element("msg").textContent, "Demo loaded and assembled.");
});

test("saved code can be loaded from cookies", () => {
	const cpu = createEmulator("LDI 5\nHLT");
	cpu.element("save-name").value = "Example";
	cpu.element("save-code").onclick();
	const savedId = cpu.element("saved-items").value;
	assert.ok(savedId);

	cpu.element("code").value = "LDI 9";
	cpu.element("load").onclick();
	cpu.element("load-saved").onclick();
	assert.equal(cpu.element("code").value, "LDI 5\nHLT");
	assert.equal(cpu.state().a, 0);
	assert.match(cpu.element("msg").textContent, /Loaded "Example"/);
});

test("saved memory states restore memory, registers, and the program counter", () => {
	const cpu = createEmulator("LDI 42\nSTA 192\nHLT");
	cpu.steps(2);
	cpu.element("save-name").value = "Snapshot";
	cpu.element("save-state").onclick();
	cpu.setMemory(192, 0);
	cpu.step();
	assert.equal(cpu.state().halted, true);

	cpu.element("load-saved").onclick();
	assert.equal(cpu.memoryAt(192), 42);
	assert.equal(cpu.state().a, 42);
	assert.equal(cpu.state().pc, 4);
	assert.equal(cpu.state().halted, false);
	assert.match(cpu.element("msg").textContent, /Restored "Snapshot"/);
});

test("cookie failures are reported instead of silently losing a save", () => {
	const cpu = createEmulator("HLT", { cookiesEnabled: false });
	cpu.element("save-name").value = "Example";
	cpu.element("save-code").onclick();
	assert.match(cpu.element("msg").textContent, /Cookies are unavailable/);
});

test("saved items can be deleted from cookies", () => {
	const cpu = createEmulator("HLT");
	cpu.element("save-name").value = "Temporary";
	cpu.element("save-code").onclick();
	assert.ok(cpu.element("saved-items").value);

	cpu.element("delete-saved").onclick();
	assert.equal(cpu.element("saved-items").value, "");
	assert.equal(cpu.element("saved-items").children.length, 1);
	assert.equal(cpu.element("msg").textContent, "Deleted the selected saved item.");
});
