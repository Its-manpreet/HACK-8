const $ = (id) => document.getElementById(id);
// The position in this list is the opcode number.
const OPS = ["HLT", "LDI", "LDB", "LDA",
            "STA", "ADD", "SUB", "ADDI",
            "SUBI", "TAB", "JMP", "JZ",
            "JNZ", "STX", "LDX", "INCB",
            "DECB", "SWP", "NAND", "NOR",
            "SHR", "SHL"];
const SCREEN_BYTES = 64;
const MEMORY_SIZES = [128, 192, 256, 512, 1024];
const QUICK_SPEED_MAX = 20;
const MAX_SPEED = 10000;
const MAX_SAVES = 8;
const SAVE_INDEX_COOKIE = "tinyComputerSaves";
const SAVE_COOKIE_PREFIX = "tinyComputerSave_";
const ADDRESS_OPS = new Set(["LDB", "LDA", "STA", "JMP", "JZ", "JNZ", "STX", "LDX"]);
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
let mem = new Uint8Array(MEMORY_SIZES.includes(Number($("memory-size").value)) ? Number($("memory-size").value) : 256);
let cpu, timer, programBytes = 0, speed = Number($("speed-number").value) || 10;
let renderedMemoryFormat = null, renderedProgramBytes = -1, renderedMemorySize = 0;

function screenStart() {
	return mem.length - SCREEN_BYTES;
}

function normalizeAddress(address) {
	return ((address % mem.length) + mem.length) % mem.length;
}

function reset() {
	cpu = { a: 0, b: 0, pc: 0, z: false, halted: false };
}

function assemble(src, memorySize = mem.length) {
	const bytes = [];
	src.split("\n").forEach((raw, i) => {
		const line = raw.split(";")[0].trim();
		if (!line) return;
		const [name, arg = "0"] = line.split(/\s+/);
		const op = OPS.indexOf(name.toUpperCase());
		const n = Number(arg);
		if (op < 0) throw Error(`Line ${i + 1}: unknown instruction ${name}`);
		if (!Number.isInteger(n) || n < 0 || n > 255) throw Error(`Line ${i + 1}: use a number from 0 to 255`);
		if (ADDRESS_OPS.has(OPS[op]) && n >= memorySize) {
			throw Error(`Line ${i + 1}: address must be below ${memorySize} for the selected memory size`);
		}
		bytes.push(op, n); // every instruction is 2 bytes
	});
	if (bytes.length > memorySize - SCREEN_BYTES) {
		throw Error(`Program is too long (${(memorySize - SCREEN_BYTES) / 2} instructions at most at this memory size)`);
	}
	return bytes;
}

function step() {
	if (cpu.halted) return;
	const op = mem[cpu.pc],
		n = mem[(cpu.pc + 1) % mem.length]; // fetch
	cpu.pc = (cpu.pc + 2) % mem.length;
	switch (
		OPS[op] // decode, execute
	) {
		case "HLT":
			cpu.halted = true;
			break;
		case "LDI":
			cpu.a = n;
			break;
		case "STA":
			mem[normalizeAddress(n)] = cpu.a;
			break;
		case "LDA":
			cpu.a = mem[normalizeAddress(n)];
			break;
		case "LDB":
			cpu.b = mem[normalizeAddress(n)];
			break;
		case "ADD":
			cpu.a = cpu.a + cpu.b;
			break;
		case "SUB":
			cpu.a = cpu.a - cpu.b;
			break;
		case "ADDI":
			cpu.a = cpu.a + n;
			break;
		case "SUBI":
			cpu.a = cpu.a - n;
			break;
        case "TAB":
            cpu.b = cpu.a;
            break;
        case "JMP":
            cpu.pc = normalizeAddress(n);
            break;
        case "JZ":
            if (cpu.z) {cpu.pc = normalizeAddress(n)};
            break;
        case "JNZ":
            if (!cpu.z) {cpu.pc = normalizeAddress(n)};
            break;
        case "STX":
            mem[normalizeAddress(n + cpu.b)] = cpu.a;
            break;
        case "LDX":
            cpu.a = mem[normalizeAddress(n + cpu.b)];
            break;
        case "INCB":
            cpu.b = (cpu.b + n) & 255;
            break;
        case "DECB":
            cpu.b = (cpu.b - n) & 255;
            break;
        case "SWP":
            let temp = cpu.b;
            cpu.b = cpu.a;
            cpu.a = temp;
            break;
        case "NAND":
            cpu.a = ~(cpu.a & cpu.b) & 255;
            break;
        case "NOR":
            cpu.a = ~(cpu.a | cpu.b) & 255;
            break;
        case "SHR":
            cpu.a = (cpu.a >> 1) & 255;
            break;
        case "SHL":
            cpu.a = (cpu.a << 1) & 255;
            break;
		default:
			cpu.halted = true;
			$("msg").textContent = `${OPS[op] || op} is not built yet`;
	}
	cpu.z = cpu.a === 0;
}

function drawPixelMatrix() {
	const g = $("screen").getContext("2d");
	for (let i = 0; i < SCREEN_BYTES; i++) {
		const px = mem[screenStart() + i];
		const r = ((px >> 5) & 7) * 36;
		const gCol = ((px >> 2) & 7) * 36;
		const b = (px & 3) * 85;
		g.fillStyle = `rgb(${r},${gCol},${b})`;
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
		case "decimal":
			return String(value);
		case "opcode":
			return address < programBytes && address % 2 === 0 ? OPS[value] || hex : hex;
		default:
			return hex;
	}
}

function drawMemory() {
	const container = $("mem");
	const cells = container.querySelectorAll(".memory-cell");
	const format = $("memory-format").value;
	const rebuild = cells.length !== mem.length || renderedMemoryFormat !== format ||
		renderedProgramBytes !== programBytes || renderedMemorySize !== mem.length;
	if (!rebuild) {
		for (let address = 0; address < mem.length; address++) {
			const cell = cells[address];
			const formatted = formatMemoryCell(mem[address], address);
			if (cell !== document.activeElement || cell.value === cell.dataset.renderedValue) {
				if (cell.value !== formatted) cell.value = formatted;
				cell.dataset.renderedValue = formatted;
			}
			const isPC = address === cpu.pc;
			if (cell.classList.contains("pc") !== isPC) cell.classList.toggle("pc", isPC);
		}
		return;
	}
	container.innerHTML = [...mem].map((value, address) => {
		const current = address === cpu.pc ? "pc" : "";
		const hexAddress = address.toString(16).padStart(2, "0");
		const opcodeCell = address < programBytes && address % 2 === 0;
		const formatted = formatMemoryCell(value, address);
		return `<input class="memory-cell ${current}" type="text" value="${formatted}" data-rendered-value="${formatted}" data-address="${address}" data-opcode="${opcodeCell}" aria-label="Memory address ${address}" title="Address 0x${hexAddress} (${address})" maxlength="4" autocomplete="off" spellcheck="false" />`;
	}).join("");
	renderedMemoryFormat = format;
	renderedProgramBytes = programBytes;
	renderedMemorySize = mem.length;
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
	$("register-a").value = Math.max(0, Math.min(255, cpu.a));
	$("register-a-value").textContent = String(cpu.a);
	$("register-b").value = cpu.b;
	$("register-b-value").textContent = String(cpu.b);
	$("regs").textContent = `A  ${cpu.a}\nB  ${cpu.b}\nPC ${cpu.pc}\nZ  ${+cpu.z}${cpu.halted ? "\nhalted" : ""}`;
}

function draw() {
	drawDisplays();
	drawMemory();
}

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
	if (!input || !input.dataset || input.dataset.address === undefined) return;
	const address = Number(input.dataset.address);
	if (!Number.isInteger(address) || address < 0 || address >= mem.length) return;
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

function stop() {
	clearTimeout(timer);
	timer = null;
	$("run").textContent = "Run";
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
	if (timer !== null) {
		clearTimeout(timer);
		scheduleStep();
	}
}

function scheduleStep() {
	timer = setTimeout(() => {
		timer = null;
		step();
		draw();
		if (cpu.halted) return stop();
		scheduleStep();
	}, 1000 / speed);
}

function setMemorySize(size, { preserve = true, redraw = true } = {}) {
	if (!MEMORY_SIZES.includes(size)) throw Error("Choose a memory size of 128, 192, or 256 bytes");
	stop();
	if (size !== mem.length || !preserve) {
		const oldMemory = mem;
		mem = new Uint8Array(size);
		if (preserve) mem.set(oldMemory.subarray(0, Math.min(oldMemory.length, size)));
		programBytes = preserve ? Math.min(programBytes, size - SCREEN_BYTES) : 0;
		if (cpu) cpu.pc = normalizeAddress(cpu.pc);
	}
	$("memory-size").value = String(size);
	if (redraw && cpu) draw();
}

function getCookie(name) {
	const prefix = `${name}=`;
	const match = document.cookie.split(";").map((part) => part.trim()).find((part) => part.startsWith(prefix));
	if (!match) return null;
	try {
		return decodeURIComponent(match.slice(prefix.length));
	} catch {
		throw Error(`The saved browser cookie "${name}" could not be decoded.`);
	}
}

function setCookie(name, value) {
	const encoded = encodeURIComponent(value);
	if (encoded.length > 3800) throw Error("This save is too large for a browser cookie. Try saving a shorter program.");
	document.cookie = `${name}=${encoded}; max-age=31536000; path=/; samesite=lax`;
	if (getCookie(name) !== value) {
		throw Error("Cookies are unavailable or this save exceeds the browser's cookie limits.");
	}
}

function removeCookie(name) {
	document.cookie = `${name}=; max-age=0; path=/; samesite=lax`;
	if (getCookie(name) !== null) throw Error(`The browser could not remove the saved cookie "${name}".`);
}

function readSavedItems() {
	const stored = getCookie(SAVE_INDEX_COOKIE);
	if (stored === null) return [];
	let items;
	try {
		items = JSON.parse(stored);
	} catch {
		throw Error("The saved-items cookie is invalid. Delete the tinyComputerSaves cookie to reset it.");
	}
	if (!Array.isArray(items) || items.length > MAX_SAVES || items.some((item) =>
		!item || typeof item.id !== "string" || !/^[a-z0-9]+$/.test(item.id) ||
		typeof item.name !== "string" || item.name.length < 1 || item.name.length > 40 ||
		!["code", "state"].includes(item.type),
	)) {
		throw Error("The saved-items cookie has an invalid format.");
	}
	return items;
}

function refreshSavedItems(selectedId = $("saved-items").value) {
	const items = readSavedItems();
	const select = $("saved-items");
	select.replaceChildren();
	const placeholder = document.createElement("option");
	placeholder.value = "";
	placeholder.textContent = items.length ? "Choose a saved item" : "No saved items";
	select.appendChild(placeholder);
	for (const item of items) {
		const option = document.createElement("option");
		option.value = item.id;
		option.textContent = `${item.name} (${item.type === "state" ? "memory state" : "code"})`;
		select.appendChild(option);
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
	const record = {
		version: 1,
		id,
		name,
		type,
		code: $("code").value,
		memorySize: mem.length,
	};
	if (type === "state") {
		record.memory = Array.from(mem);
		record.programBytes = programBytes;
		record.cpu = { ...cpu };
	}

	const recordCookie = `${SAVE_COOKIE_PREFIX}${id}`;
	setCookie(recordCookie, JSON.stringify(record));
	try {
		setCookie(SAVE_INDEX_COOKIE, JSON.stringify([...items, { id, name, type }]));
	} catch (error) {
		removeCookie(recordCookie);
		throw error;
	}
	refreshSavedItems(id);
	$("msg").textContent = `Saved "${name}" in this browser.`;
}

function loadSavedItem() {
	const id = $("saved-items").value;
	if (!id) throw Error("Choose a saved item first.");
	const item = readSavedItems().find((savedItem) => savedItem.id === id);
	if (!item) throw Error("That saved item is no longer available.");
	const stored = getCookie(`${SAVE_COOKIE_PREFIX}${id}`);
	if (stored === null) throw Error("The saved item cookie is missing.");
	let record;
	try {
		record = JSON.parse(stored);
	} catch {
		throw Error("The selected saved item contains invalid data.");
	}
	if (!record || record.version !== 1 || record.id !== id || record.type !== item.type ||
		typeof record.code !== "string" || !MEMORY_SIZES.includes(record.memorySize)) {
		throw Error("The selected saved item has an invalid format.");
	}

	if (record.type === "code") {
		setMemorySize(record.memorySize, { preserve: false, redraw: false });
		$("code").value = record.code;
		load();
		if (!$("msg").textContent) $("msg").textContent = `Loaded "${item.name}".`;
		return;
	}

	if (!Array.isArray(record.memory) || record.memory.length !== record.memorySize ||
		record.memory.some((value) => !Number.isInteger(value) || value < 0 || value > 255) ||
		!record.cpu || !Number.isInteger(record.cpu.a) ||
		!Number.isInteger(record.cpu.b) || record.cpu.b < 0 || record.cpu.b > 255 ||
		!Number.isInteger(record.cpu.pc) || record.cpu.pc < 0 || record.cpu.pc >= record.memorySize ||
		typeof record.cpu.z !== "boolean" || typeof record.cpu.halted !== "boolean" ||
		!Number.isInteger(record.programBytes) || record.programBytes < 0 ||
		record.programBytes > record.memorySize - SCREEN_BYTES || record.programBytes % 2 !== 0) {
		throw Error("The selected memory state contains invalid data.");
	}
	stop();
	$("memory-size").value = String(record.memorySize);
	mem = Uint8Array.from(record.memory);
	cpu = { ...record.cpu };
	programBytes = record.programBytes;
	$("code").value = record.code;
	draw();
	$("msg").textContent = `Restored "${item.name}".`;
}

function deleteSavedItem() {
	const id = $("saved-items").value;
	if (!id) throw Error("Choose a saved item first.");
	const items = readSavedItems();
	if (!items.some((item) => item.id === id)) throw Error("That saved item is no longer available.");
	const remaining = items.filter((item) => item.id !== id);
	setCookie(SAVE_INDEX_COOKIE, JSON.stringify(remaining));
	try {
		removeCookie(`${SAVE_COOKIE_PREFIX}${id}`);
	} catch (error) {
		setCookie(SAVE_INDEX_COOKIE, JSON.stringify(items));
		throw error;
	}
	refreshSavedItems();
	$("msg").textContent = "Deleted the selected saved item.";
}

function loadDemo() {
	const start = screenStart();
	const demos = {
		"display-value": `LDI 42\nSTA ${start}\nHLT`,
		counter: `LDI 0\nSTA ${start}\nLDA ${start}\nADDI 1\nSTA ${start}\nJMP 4`,
		"color-swatch": `LDI 255\nSTA ${start}\nLDI 224\nSTA ${start + 1}\nLDI 28\nSTA ${start + 2}\nLDI 3\nSTA ${start + 3}\nHLT`,
		"register-math": "LDI 7\nTAB\nLDI 35\nADD\nHLT",
	};
	const code = demos[$("demo-program").value];
	if (!code) throw Error("Choose a demo program.");
	$("code").value = code;
	load();
	if (!$("msg").textContent) $("msg").textContent = "Demo loaded and assembled.";
}

function load() {
	stop();
	reset();
	mem.fill(0);
	programBytes = 0;
	$("msg").textContent = "";
	try {
		const bytes = assemble($("code").value);
		mem.set(bytes);
		programBytes = bytes.length;
	} catch (e) {
		$("msg").textContent = e.message;
		cpu.halted = true;
	}
	draw();
}

$("load").onclick = load;
$("step").onclick = () => {
	stop();
	step();
	draw();
};
$("speed").oninput = () => {
	setSpeed(Number($("speed").value));
};
$("speed-number").onchange = () => setSpeed(Number($("speed-number").value));
$("display-mode").onchange = draw;
$("memory-format").onchange = draw;
$("mem").oninput = editMemoryCell;
$("mem").onchange = editMemoryCell;
$("memory-size").onchange = () => {
	const oldSize = mem.length;
	const size = Number($("memory-size").value);
	try {
		setMemorySize(size);
		const removed = oldSize > size ? ` Bytes above ${size - 1} were discarded.` : "";
		let sourceWarning = "";
		try {
			assemble($("code").value, size);
		} catch (error) {
			sourceWarning = ` Current source needs adjustment: ${error.message}`;
		}
		$("msg").textContent = `Memory set to ${size} bytes; overlapping cells were preserved.${removed}${sourceWarning}`;
	} catch (error) {
		$("memory-size").value = String(mem.length);
		$("msg").textContent = error.message;
	}
};
$("load-demo").onclick = () => {
	try {
		loadDemo();
	} catch (error) {
		$("msg").textContent = error.message;
	}
};
$("save-code").onclick = () => {
	try {
		saveItem("code");
	} catch (error) {
		$("msg").textContent = error.message;
	}
};
$("save-state").onclick = () => {
	try {
		saveItem("state");
	} catch (error) {
		$("msg").textContent = error.message;
	}
};
$("saved-items").onchange = () => refreshSavedItems();
$("load-saved").onclick = () => {
	try {
		loadSavedItem();
	} catch (error) {
		$("msg").textContent = error.message;
	}
};
$("delete-saved").onclick = () => {
	try {
		deleteSavedItem();
	} catch (error) {
		$("msg").textContent = error.message;
	}
};
$("run").onclick = () => {
	if (timer !== null) return stop();
	$("run").textContent = "Pause";
	scheduleStep();
};
load();
try {
	refreshSavedItems();
} catch (error) {
	$("msg").textContent = error.message;
}
