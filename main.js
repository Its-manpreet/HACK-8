const $ = (id) => document.getElementById(id);
// The position in this list is the opcode number.
const OPS = ["HLT", "LDI", "LDB", "LDA", "STA", "ADD", "SUB", "ADDI", "SUBI", "TAB", "JMP", "JZ", "JNZ"];
const mem = new Uint8Array(256); // 0-191 program and data, 192-255 screen
let cpu, timer;

function reset() {
	cpu = { a: 0, b: 0, pc: 0, z: false, halted: false };
}

function assemble(src) {
	const bytes = [];
	src.split("\n").forEach((raw, i) => {
		const line = raw.split(";")[0].trim();
		if (!line) return;
		const [name, arg = "0"] = line.split(/\s+/);
		const op = OPS.indexOf(name.toUpperCase());
		const n = Number(arg);
		if (op < 0) throw Error(`Line ${i + 1}: unknown instruction ${name}`);
		if (!Number.isInteger(n) || n < 0 || n > 255) throw Error(`Line ${i + 1}: use a number from 0 to 255`);
		bytes.push(op, n); // every instruction is 2 bytes
	});
	if (bytes.length > 192) throw Error("Program is too long (96 instructions at most)");
	return bytes;
}

function step() {
	if (cpu.halted) return;
	const op = mem[cpu.pc],
		n = mem[(cpu.pc + 1) & 255]; // fetch
	cpu.pc = (cpu.pc + 2) & 255;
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
			mem[n] = cpu.a;
			break;
		case "LDA":
			cpu.a = mem[n];
			break;
		case "LDB":
			cpu.b = mem[n];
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
            cpu.pc = n & 255;
            break;
        case "JZ":
            if (cpu.z) {cpu.pc = n & 255};
            break;
        case "JNZ":
            if (!cpu.z) {cpu.pc = n & 255};
            break;
		default:
			cpu.halted = true;
			$("msg").textContent = `${OPS[op] || op} is not built yet`;
	}
	cpu.z = cpu.a === 0;
}

function draw() {
	const g = $("screen").getContext("2d");
	g.clearRect(0, 0, 8, 8);
	g.fillStyle = "#f2a900";
	for (let i = 0; i < 64; i++) if (mem[192 + i]) g.fillRect(i % 8, i >> 3, 1, 1);
	$("regs").textContent = `A  ${cpu.a}\nB  ${cpu.b}\nPC ${cpu.pc}\nZ  ${+cpu.z}${cpu.halted ? "\nhalted" : ""}`;
	$("mem").innerHTML = [...mem].map((v, i) => `<span class="${i === cpu.pc ? "pc" : ""}">${v.toString(16).padStart(2, "0")}</span>`).join("");
}

function stop() {
	clearInterval(timer);
	timer = null;
	$("run").textContent = "Run";
}

function load() {
	stop();
	reset();
	mem.fill(0);
	$("msg").textContent = "";
	try {
		mem.set(assemble($("code").value));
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
$("run").onclick = () => {
	if (timer) return stop();
	$("run").textContent = "Pause";
	timer = setInterval(() => {
		step();
		draw();
		if (cpu.halted) stop();
	}, 100);
};
load();
