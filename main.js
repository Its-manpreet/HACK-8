const $ = (id) => document.getElementById(id);
const OPS = ["HLT", "LDI", "LDA", "LDB",
	        "STA", "ADD", "SUB", "ADDI",
	        "SUBI", "TAB", "JMP", "JZ",
	        "JNZ", "STX", "LDX", "INCB",
	        "DECB", "SWP", "NAND", "NOR",
	        "SHR", "SHL", "PUSH", "POP",
	        "CALL", "RET", "PUSHI"];
const SCREEN_BYTES = 64;
const MEMORY_SIZE = 256;
const KEY_ADDR = 190;
const STATUS_ADDR = 191;
const PROGRAM_LIMIT = KEY_ADDR; // bytes 0-189 are program, data and stack
const STACK_TOP = KEY_ADDR;
const QUICK_SPEED_MAX = 20;
const MAX_SPEED = 1000000;
const MAX_SAVES = 8;
const SAVE_KEY = "tinyComputerSaves";
const SEGMENTS_7 = [
	["A", "M 18 14 H 82"],
	["B", "M 86 22 V 76"],
	["C", "M 86 100 V 154"],
	["D", "M 18 166 H 82"],
	["E", "M 14 100 V 154"],
	["F", "M 14 22 V 76"],
	["G", "M 18 83 H 82"],
];
const SEGMENTS_16 = [
	["A1", "M 17 14 H 47"],
	["A2", "M 53 14 H 83"],
	["B", "M 87 22 V 76"],
	["C", "M 87 100 V 154"],
	["D2", "M 53 166 H 83"],
	["D1", "M 17 166 H 47"],
	["E", "M 13 100 V 154"],
	["F", "M 13 22 V 76"],
	["G1", "M 18 86 H 47"],
	["G2", "M 53 86 H 82"],
	["H", "M 18 25 L 45 78"],
	["I", "M 82 25 L 55 78"],
	["J", "M 18 153 L 45 96"],
	["K", "M 82 153 L 55 96"],
	["L", "M 50 21 V 77"],
	["M", "M 50 98 V 159"],
];

let mem = new Uint8Array(MEMORY_SIZE);
let cpu, programBytes = 0, speed = Number($("speed-number").value) || 10;
let frame = null; // requestAnimationFrame id while running
let speedSampleStart = 0, speedSampleSteps = 0;
let renderedMemoryFormat = null, renderedProgramBytes = -1;

// ---------- keyboard ----------
const READY_BIT = 0x80;
const BTN_MASK = {
	ArrowUp: 0x40, ArrowDown: 0x20, ArrowLeft: 0x10, ArrowRight: 0x08,
	" ": 0x04, a: 0x02, A: 0x02, b: 0x01, B: 0x01,
};
// Tab and Escape are left alone so keyboard users can move around the page.
const SPECIAL_KEY_CODES = {
	Backspace: 8, Enter: 13, Delete: 127,
	ArrowUp: 128, ArrowDown: 129, ArrowLeft: 130, ArrowRight: 131,
};

let keyQueue = [];
let keyReady = false;
let currentKey = 0;
let heldButtons = 0;

function syncInputMMIO() {
	if (!keyReady && keyQueue.length > 0) {
		currentKey = keyQueue.shift();
		keyReady = true;
	}
	mem[KEY_ADDR] = keyReady ? currentKey : 0;
	mem[STATUS_ADDR] = (keyReady ? READY_BIT : 0) | heldButtons;
}

function clearInputState() {
	keyQueue = [];
	keyReady = false;
	currentKey = 0;
	heldButtons = 0;
	syncInputMMIO();
}

// Reading the key byte uses up that key, so the next one can arrive.
function read(address) {
	const value = mem[address];
	if (address === KEY_ADDR && keyReady) {
		keyReady = false;
		syncInputMMIO();
	}
	return value;
}

function isTypingTarget(el) {
	if (!el) return false;
	return ["TEXTAREA", "INPUT", "SELECT"].includes(el.tagName) || el.isContentEditable;
}

// Keys go to the program while it runs, or when no control has focus.
function wantsKey(e) {
	if (e.ctrlKey || e.metaKey || e.altKey || isTypingTarget(e.target)) return false;
	return frame !== null || e.target === document.body || e.target === $("screen");
}

window.addEventListener("keydown", (e) => {
	if (!wantsKey(e)) return;
	const code = SPECIAL_KEY_CODES[e.key] ??
		(e.key.length === 1 && e.key.charCodeAt(0) <= 255 ? e.key.charCodeAt(0) : undefined);
	if (code === undefined) return;
	// Only block scrolling and button presses while a program is running.
	if (frame !== null) e.preventDefault();
	heldButtons |= BTN_MASK[e.key] ?? 0;
	if (!e.repeat && keyQueue.length < 16) keyQueue.push(code);
	syncInputMMIO();
});

window.addEventListener("keyup", (e) => {
	if (frame !== null && wantsKey(e) && e.key === " ") e.preventDefault();
	heldButtons &= ~(BTN_MASK[e.key] ?? 0);
	syncInputMMIO();
});

window.addEventListener("blur", () => {
	heldButtons = 0;
	syncInputMMIO();
});

// ---------- CPU ----------
function screenStart() {
	return mem.length - SCREEN_BYTES;
}

function reset() {
	cpu = { a: 0, b: 0, pc: 0, sc: STACK_TOP, z: false, halted: false };
	clearInputState();
}

function assemble(src) {
	const bytes = [];
	const labels = new Map();
	const fixups = []; // jumps, resolved once every label is known
	const JUMP_OPS = new Set(["JMP", "JZ", "JNZ", "CALL"]);
	const NO_ARG = new Set(["HLT", "ADD", "SUB", "TAB", "SWP", "NAND", "NOR", "SHR", "SHL", "POP", "RET"]);

	src.split("\n").forEach((raw, i) => {
		const line = raw.split(";")[0].trim();
		if (!line) return;
		const fail = (text) => { throw Error(`Line ${i + 1}: ${text}`); };

		if (line.startsWith(":")) {
			const label = line.slice(1).trim();
			if (!/^[A-Za-z_]\w*$/.test(label)) fail("put a label on its own line, using letters, digits or _");
			if (labels.has(label)) fail(`duplicate label ${label}`);
			labels.set(label, bytes.length);
			return;
		}

		const [name, arg, ...extra] = line.split(/\s+/);
		let upper = name.toUpperCase();
		if (!OPS.includes(upper)) fail(`unknown instruction ${name}`);
		if (extra.length || (NO_ARG.has(upper) && arg !== undefined)) fail("too many values");
		// "PUSH" pushes A; "PUSH 5" (even "PUSH 0") pushes the number.
		if (upper === "PUSH" && arg !== undefined) upper = "PUSHI";
		if ((upper === "PUSHI" || JUMP_OPS.has(upper)) && arg === undefined) fail(`${name} needs a value`);

		let n = upper === "INCB" || upper === "DECB" ? 1 : 0;
		if (arg !== undefined) {
			if (JUMP_OPS.has(upper) && /^[A-Za-z_]/.test(arg)) {
				fixups.push({ line: i + 1, at: bytes.length + 1, label: arg });
			} else {
				n = Number(arg);
				if (!Number.isInteger(n) || n < 0 || n > 255) fail("use a number from 0 to 255");
				if (JUMP_OPS.has(upper)) fixups.push({ line: i + 1, at: bytes.length + 1 });
			}
		}
		bytes.push(OPS.indexOf(upper), n);
	});

	if (bytes.length > PROGRAM_LIMIT) {
		throw Error(`Program is too long (${PROGRAM_LIMIT / 2} instructions at most)`);
	}

	for (const { line, at, label } of fixups) {
		if (label !== undefined) {
			if (!labels.has(label)) throw Error(`Line ${line}: unknown label ${label}`);
			bytes[at] = labels.get(label);
		}
		// A jump to the very end lands on a zero byte, which is HLT.
		if (bytes[at] > bytes.length || bytes[at] % 2 !== 0) {
			throw Error(`Line ${line}: jump target must be an instruction in the program`);
		}
	}
	return bytes;
}

function fault(message) {
	cpu.halted = true;
	$("msg").textContent = message;
}

function push(value) {
	if (cpu.sc <= programBytes) return fault("Stack overflow: it reached your program.");
	cpu.sc -= 1;
	mem[cpu.sc] = value;
}

function pop() {
	if (cpu.sc >= STACK_TOP) {
		fault("Stack is empty: POP or RET without a matching PUSH or CALL.");
		return null;
	}
	return mem[cpu.sc++];
}

function step() {
	syncInputMMIO();
    if (cpu.pc === KEY_ADDR) { cpu.halted = true; return; }
	if (cpu.halted) return;
	const op = mem[cpu.pc], n = mem[(cpu.pc + 1) % MEMORY_SIZE]; // fetch
	cpu.pc = (cpu.pc + 2) % MEMORY_SIZE;
	let flagSource = null; // value Z should test, if not A
	switch (OPS[op]) { // decode, execute
		case "HLT": cpu.halted = true; break;
		case "LDI": cpu.a = n; break;
		case "STA": mem[n] = cpu.a; break;
		case "LDA": cpu.a = read(n); break;
		case "LDB": cpu.b = read(n); break;
		case "ADD": cpu.a = (cpu.a + cpu.b) & 255; break;
		case "SUB": cpu.a = (cpu.a - cpu.b) & 255; break;
		case "ADDI": cpu.a = (cpu.a + n) & 255; break;
		case "SUBI": cpu.a = (cpu.a - n) & 255; break;
		case "TAB": cpu.b = cpu.a; break;
		case "JMP": cpu.pc = n; break;
		case "JZ": if (cpu.z) cpu.pc = n; return; // jumps keep Z
		case "JNZ": if (!cpu.z) cpu.pc = n; return;
		case "STX": mem[(n + cpu.b) & 255] = cpu.a; break;
		case "LDX": cpu.a = read((n + cpu.b) & 255); break;
		case "INCB": cpu.b = (cpu.b + n) & 255; flagSource = cpu.b; break;
		case "DECB": cpu.b = (cpu.b - n) & 255; flagSource = cpu.b; break;
		case "SWP": [cpu.a, cpu.b] = [cpu.b, cpu.a]; break;
		case "NAND": cpu.a = ~(cpu.a & cpu.b) & 255; break;
		case "NOR": cpu.a = ~(cpu.a | cpu.b) & 255; break;
		case "SHR": cpu.a >>= 1; break;
		case "SHL": cpu.a = (cpu.a << 1) & 255; break;
		case "PUSH": push(cpu.a); return;
		case "PUSHI": push(n); return;
		case "POP": {
			const value = pop();
			if (value === null) return;
			cpu.a = value;
			break;
		}
		case "CALL":
			push(cpu.pc);
			if (!cpu.halted) cpu.pc = n;
			return;
		case "RET": {
			const value = pop();
			if (value !== null) cpu.pc = value;
			return;
		}
		default:
			fault(`Unknown opcode ${op}`);
			return;
	}
	cpu.z = (flagSource ?? cpu.a) === 0;
}

// ---------- drawing ----------
function drawPixelMatrix() {
	const g = $("screen").getContext("2d");
	for (let i = 0; i < SCREEN_BYTES; i++) {
		const px = mem[screenStart() + i];
		g.fillStyle = `rgb(${((px >> 5) & 7) * 36},${((px >> 2) & 7) * 36},${(px & 3) * 85})`;
		g.fillRect(i % 8, i >> 3, 1, 1);
	}
}

function drawSegmentDisplay(mode) {
	const bytesPerGlyph = mode === "sixteen-segment" ? 2 : 1;
	const shapes = bytesPerGlyph === 2 ? SEGMENTS_16 : SEGMENTS_7;
	const glyphCount = SCREEN_BYTES / bytesPerGlyph;
	const start = screenStart();
	const display = $("segment-display");
	display.innerHTML = Array.from({ length: glyphCount }, (_, glyphIndex) => {
		const address = start + glyphIndex * bytesPerGlyph;
		let mask = mem[address];
		if (bytesPerGlyph === 2) mask |= mem[address + 1] << 8;
		const segments = shapes.map(([name, path], bit) =>
			`<path class="segment${mask & (1 << bit) ? " on" : ""}" data-segment="${name}" d="${path}" />`,
		).join("");
		const decimalPoint = mode === "eight-segment"
			? `<circle class="segment${mask & 0x80 ? " on" : ""}" data-segment="DP" cx="91" cy="162" r="5" />`
			: "";
		return `<svg viewBox="0 0 100 180" aria-hidden="true">${segments}${decimalPoint}</svg>`;
	}).join("");
	display.dataset.mode = mode;
	const type = mode === "seven-segment" ? "7-segment" :
		mode === "eight-segment" ? "8-segment" : "16-segment";
	display.setAttribute("aria-label", `${type} display with ${glyphCount} memory-mapped characters at addresses ${start}-${start + SCREEN_BYTES - 1}`);
	const help = {
		"seven-segment": `64 characters at addresses ${start}-${start + SCREEN_BYTES - 1}; character n uses address ${start}+n. Bit 0=A, 1=B, 2=C, 3=D, 4=E, 5=F, 6=G; 1 = lit.`,
		"eight-segment": `64 characters at addresses ${start}-${start + SCREEN_BYTES - 1}; character n uses address ${start}+n. Bits 0-6 map A-G in order; bit 7=decimal point; 1 = lit.`,
		"sixteen-segment": `32 characters at addresses ${start}-${start + SCREEN_BYTES - 1}; character n uses low byte at ${start}+2n and high byte at ${start}+2n+1. Low-byte bits 0-7=A1,A2,B,C,D2,D1,E,F; high-byte bits 0-7=G1,G2,H,I,J,K,L,M; 1 = lit.`,
	};
	$("segment-help").textContent = help[mode];
}

function formatMemoryCell(value, address) {
	const hex = value.toString(16).padStart(2, "0");
	switch ($("memory-format").value) {
		case "decimal": return String(value);
		case "opcode": return address < programBytes && address % 2 === 0 ? OPS[value] || hex : hex;
		default: return hex;
	}
}

function drawMemory() {
	const container = $("mem");
	const cells = container.querySelectorAll(".memory-cell");
	const format = $("memory-format").value;
	const rebuild = cells.length !== mem.length || renderedMemoryFormat !== format ||
		renderedProgramBytes !== programBytes;
	if (!rebuild) {
		for (let address = 0; address < mem.length; address++) {
			const cell = cells[address];
			const formatted = formatMemoryCell(mem[address], address);
			if (cell !== document.activeElement || cell.value === cell.dataset.renderedValue) {
				if (cell.value !== formatted) cell.value = formatted;
				cell.dataset.renderedValue = formatted;
			}
			cell.classList.toggle("pc", address === cpu.pc);
		}
		return;
	}
	container.innerHTML = [...mem].map((value, address) => {
		const current = address === cpu.pc ? "pc" : "";
		const hexAddress = address.toString(16).padStart(2, "0");
		const opcodeCell = address < programBytes && address % 2 === 0;
		const formatted = formatMemoryCell(value, address);
		return `<input class="memory-cell ${current}" type="text" value="${formatted}" data-rendered-value="${formatted}" data-address="${address}" data-opcode="${opcodeCell}" aria-label="Memory address ${address}" title="Address 0x${hexAddress} (${address})" maxlength="5" autocomplete="off" spellcheck="false" />`;
	}).join("");
	renderedMemoryFormat = format;
	renderedProgramBytes = programBytes;
}

function drawDisplays() {
	const mode = $("display-mode").value;
	const segmentMode = ["seven-segment", "eight-segment", "sixteen-segment"].includes(mode);
	$("screen").hidden = mode !== "matrix";
	$("segment-display").hidden = !segmentMode;
	$("segment-help").hidden = !segmentMode;
	$("register-display").hidden = mode !== "registers";
	if (mode === "matrix") drawPixelMatrix();
	if (segmentMode) drawSegmentDisplay(mode);
	$("register-a").value = cpu.a;
	$("register-a-value").textContent = String(cpu.a);
	$("register-b").value = cpu.b;
	$("register-b-value").textContent = String(cpu.b);
	$("regs").textContent = `A  ${cpu.a}\nB  ${cpu.b}\nPC ${cpu.pc}\nZ  ${+cpu.z}${cpu.halted ? "\nhalted" : ""}`;
}

function draw() {
	drawDisplays();
	drawMemory();
}

// ---------- memory editing ----------
function parseMemoryCell(input) {
	const value = input.value.trim();
	if ($("memory-format").value === "opcode" && input.dataset.opcode === "true") {
		const opcode = OPS.indexOf(value.toUpperCase());
		if (opcode >= 0) return opcode;
	}
	const decimal = $("memory-format").value === "decimal";
	const pattern = decimal ? /^\d+$/ : /^(?:0x)?[0-9a-f]{1,2}$/i;
	if (!pattern.test(value)) return null;
	const parsed = Number.parseInt(value.replace(/^0x/i, ""), decimal ? 10 : 16);
	return parsed <= 255 ? parsed : null;
}

function editMemoryCell(event) {
	const input = event.target;
	if (!input?.dataset || input.dataset.address === undefined) return;
	const address = Number(input.dataset.address);
	const value = parseMemoryCell(input);
	if (value === null) {
		$("msg").textContent = $("memory-format").value === "decimal"
			? "Enter a whole number from 0 to 255."
			: "Enter a byte in hexadecimal or a valid opcode mnemonic.";
		return;
	}
	mem[address] = value;
	$("msg").textContent = `Memory address ${address} set to ${value.toString(16).padStart(2, "0")}.`;
	drawDisplays();
	if (event.type === "change") {
		input.value = formatMemoryCell(value, address);
		input.dataset.renderedValue = input.value;
		drawMemory();
	}
}

// ---------- running ----------
function stop() {
	if (frame !== null) cancelAnimationFrame(frame);
	frame = null;
	speedSampleSteps = 0;
	$("run").textContent = "Run";
	$("actual-speed").textContent = "Stopped";
}

// Run however many steps are due since the last frame, then draw once.
function run() {
	let last = performance.now(), due = 0;
	speedSampleStart = last;
	speedSampleSteps = 0;
	$("actual-speed").textContent = "Measuring...";
	const tick = (now) => {
		due += Math.max(0, Math.min(now - last, 100)) * speed / 1000;
		last = now;
		let ran = 0;
		while (due >= 1 && !cpu.halted) {
			step();
			due -= 1;
			ran++;
		}
		speedSampleSteps += ran;
		const elapsed = now - speedSampleStart;
		if (elapsed >= 1000) {
			$("actual-speed").textContent = `${Math.round(speedSampleSteps * 1000 / elapsed)} steps/s`;
			speedSampleStart = now;
			speedSampleSteps = 0;
		}
		if (ran > 0) draw();
		if (cpu.halted) return stop();
		frame = requestAnimationFrame(tick);
	};
	$("run").textContent = "Pause";
	frame = requestAnimationFrame(tick);
}

function setSpeed(value) {
	if (!Number.isInteger(value) || value < 1 || value > MAX_SPEED) {
		$("speed-number").value = String(speed);
		$("msg").textContent = `Enter a whole-number speed from 1 to ${MAX_SPEED} steps/s.`;
		return;
	}
	speed = value;
	$("speed").value = String(Math.min(speed, QUICK_SPEED_MAX));
	$("speed-number").value = String(speed);
	$("speed-value").textContent = `${speed} steps/s`;
	if (frame !== null) {
		speedSampleStart = performance.now();
		speedSampleSteps = 0;
		$("actual-speed").textContent = "Measuring...";
	}
}

// ---------- saving (localStorage) ----------
function readSavedItems() {
	let items;
	try {
		items = JSON.parse(localStorage.getItem(SAVE_KEY) ?? "[]");
	} catch {
		throw Error("Saved items could not be read from this browser.");
	}
	if (!Array.isArray(items)) throw Error("Saved items have an invalid format.");
	return items.filter((item) => item && typeof item.id === "string" &&
		typeof item.name === "string" && typeof item.code === "string");
}

function writeSavedItems(items) {
	try {
		localStorage.setItem(SAVE_KEY, JSON.stringify(items));
	} catch {
		throw Error("This browser would not store the save.");
	}
}

// Copies the code from old cookie saves into localStorage, then removes those cookies.
function migrateCookieSaves() {
	const cookie = (name) => {
		const found = document.cookie.split("; ").find((part) => part.startsWith(`${name}=`));
		return found ? JSON.parse(decodeURIComponent(found.slice(name.length + 1))) : null;
	};
	const index = cookie("tinyComputerSaves");
	if (!index) return;
	const items = readSavedItems();
	const oldNames = [];
	for (const { id } of index) {
		const record = cookie(`tinyComputerSave_${id}`);
		if (record?.code !== undefined) items.push({ id, name: record.name, type: "code", code: record.code });
		oldNames.push(`tinyComputerSave_${id}`);
	}
	writeSavedItems(items);
	for (const name of [...oldNames, "tinyComputerSaves"]) {
		document.cookie = `${name}=; max-age=0; path=/; samesite=lax`;
	}
}

function refreshSavedItems(selectedId = $("saved-items").value) {
	const items = readSavedItems();
	const select = $("saved-items");
	select.replaceChildren(new Option(items.length ? "Choose a saved item" : "No saved items", ""));
	for (const item of items) {
		select.appendChild(new Option(`${item.name} (${item.type === "state" ? "memory state" : "code"})`, item.id));
	}
	select.value = items.some((item) => item.id === selectedId) ? selectedId : "";
	$("load-saved").disabled = !select.value;
	$("delete-saved").disabled = !select.value;
}

function saveItem(type) {
	const name = $("save-name").value.trim();
	if (!name) throw Error("Enter a name before saving.");
	if (name.length > 40) throw Error("Save names must be 40 characters or fewer.");
	const items = readSavedItems();
	if (items.length >= MAX_SAVES) throw Error(`You can save up to ${MAX_SAVES} items. Delete one before saving another.`);
	const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
	const record = { id, name, type, code: $("code").value };
	if (type === "state") {
		record.memory = Array.from(mem);
		record.programBytes = programBytes;
		record.cpu = { ...cpu };
	}
	writeSavedItems([...items, record]);
	refreshSavedItems(id);
	$("msg").textContent = `Saved "${name}" in this browser.`;
}

function selectedItem() {
	const item = readSavedItems().find((saved) => saved.id === $("saved-items").value);
	if (!item) throw Error("Choose a saved item first.");
	return item;
}

function loadSavedItem() {
	const item = selectedItem();
	if (item.type !== "state") {
		$("code").value = item.code;
		load();
		if (!$("msg").textContent) $("msg").textContent = `Loaded "${item.name}".`;
		return;
	}
	const isByte = (v) => Number.isInteger(v) && v >= 0 && v <= 255;
	const { memory, cpu: saved, programBytes: size } = item;
	if (!Array.isArray(memory) || memory.length !== MEMORY_SIZE || !memory.every(isByte) ||
		!saved || ![saved.a, saved.b, saved.pc, saved.sc].every(isByte) || saved.sc > STACK_TOP ||
		typeof saved.z !== "boolean" || typeof saved.halted !== "boolean" ||
		!isByte(size) || size > PROGRAM_LIMIT || size % 2 !== 0) {
		throw Error("The selected memory state contains invalid data.");
	}
	stop();
	mem = Uint8Array.from(memory);
	cpu = { ...saved };
	programBytes = size;
	clearInputState();
	$("code").value = item.code;
	draw();
	$("msg").textContent = `Restored "${item.name}".`;
}

function deleteSavedItem() {
	const { id } = selectedItem();
	writeSavedItems(readSavedItems().filter((item) => item.id !== id));
	refreshSavedItems();
	$("msg").textContent = "Deleted the selected saved item.";
}

// ---------- loading programs ----------
function loadDemo() {
	const start = screenStart();
	const demos = {
		"rainbow-sweep": {
			displayMode: "matrix",
			code: `LDI 0
STA 180         ; 180 = base color offset

:frame
LDA 180
STA 181         ; 181 = current pixel color
LDI 0
TAB             ; B = pixel index (0-63)

:draw_loop
LDA 181
STX ${start}         ; write color to pixel (192 + B)
ADDI 3          ; step color value
STA 181
INCB
LDI 64
SUB             ; 64 - B
JNZ draw_loop

LDA 180
ADDI 1          ; shift base color for next frame
STA 180
JMP frame`,
		},
		"segment-spinner": {
			displayMode: "seven-segment",
			code: `:reset
LDI 1           ; start at segment A (0x01)

:spin
STA ${start}         ; display segment
SHL             ; shift left to next segment
TAB             ; save next value in B
SUBI 64         ; check if we reached segment G (bit 6 = 64)
JZ reset        ; if G, wrap back to A
SWP             ; restore value to A
JMP spin`,
		},
	};
	const demo = demos[$("demo-program").value];
	if (!demo) throw Error("Choose a demo program.");
	$("display-mode").value = demo.displayMode;
	$("code").value = demo.code;
	load();
	if (!$("msg").textContent) $("msg").textContent = "Demo loaded and assembled.";
}

function load() {
	stop();
	mem.fill(0);
	reset();
	programBytes = 0;
	$("msg").textContent = "";
	try {
		const bytes = assemble($("code").value);
		mem.set(bytes);
		programBytes = bytes.length;
	} catch (e) {
		fault(e.message);
	}
	draw();
}

// Show any error in the message line instead of failing silently.
const guard = (action) => () => {
	try {
		action();
	} catch (error) {
		$("msg").textContent = error.message;
	}
};

$("load").onclick = load;
$("step").onclick = () => { stop(); step(); draw(); };
$("run").onclick = () => (frame !== null ? stop() : run());
$("speed").oninput = () => setSpeed(Number($("speed").value));
$("speed-number").onchange = () => setSpeed(Number($("speed-number").value));
$("display-mode").onchange = draw;
$("memory-format").onchange = draw;
$("mem").oninput = editMemoryCell;
$("mem").onchange = editMemoryCell;
$("load-demo").onclick = guard(loadDemo);
$("save-code").onclick = guard(() => saveItem("code"));
$("save-state").onclick = guard(() => saveItem("state"));
$("saved-items").onchange = guard(() => refreshSavedItems());
$("load-saved").onclick = guard(loadSavedItem);
$("delete-saved").onclick = guard(deleteSavedItem);
load();
guard(migrateCookieSaves)();
guard(refreshSavedItems)();