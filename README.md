# HACK-8
A simple 8 bit CPU emulator. built in javascript. runs in a browser.

## Instructions

`HLT` - halt the CPU
`LDI n` - load immediate value n into register A
`STA n` - store value from register A into memory at n
`LDA n` - load value from memory at n into register A
`LDB n` - load value from memory at n into register B
`ADD` - add value from register B to register A
`SUB` - subtract value from register B from register A
`ADDI n` - add immediate value n to register A
`SUBI n` - subtract immediate value n from register A
`TAB` - transfer value from register A to register B
`JMP n` - jump to instruction at memory address n
`JZ n` - jump to instruction at memory address n if register A is zero
`JNZ n` - jump to instruction at memory address n if register A is not zero
`STX n` - store value from register A into memory at address n + register B (indexed store)
`LDX n` - load value from memory at address n + register B into register A (indexed load)
`INCB n` - increment register B by n
`DECB n` - decrement register B by n
`SWP` - swap values between register A and register B
`NAND` - bitwise NAND operation between register A and register B, result stored in register A
`NOR` - bitwise NOR operation between register A and register B, result stored in register A
`SHR` - shift register A right by 1 bit
`SHL` - shift register A left by 1 bit

## Displays and memory

Choose an RGB pixel matrix, direct-control 7-segment and 8-segment displays, a 16-segment display, or A/B register meters. Segment modes use the same final 64 display-memory bytes as the matrix. A set bit lights its corresponding segment; a cleared bit turns it off.

The display-memory range begins at `memory size - 64`. For the supported sizes, that is `64-127` for 128 bytes, `128-191` for 192 bytes, and `192-255` for 256 bytes.

- **7-segment:** 64 characters, one byte per character. Character `n` (zero-based) is at `start + n`. Bits map as `0=A, 1=B, 2=C, 3=D, 4=E, 5=F, 6=G`; bit 7 is unused.
- **8-segment:** Same addresses and bit assignments as 7-segment, plus bit 7 controls the decimal point.
- **16-segment:** 32 characters, two bytes per character. Character `n` uses the low byte at `start + 2n` and high byte at `start + 2n + 1`. Low-byte bits map as `0=A1, 1=A2, 2=B, 3=C, 4=D2, 5=D1, 6=E, 7=F`. High-byte bits map as `0=G1, 1=G2, 2=H, 3=I, 4=J, 5=K, 6=L, 7=M`.

For example, with 256 bytes of memory, the display starts at address 192. In 7/8-segment mode, address 192 is character 0; setting it to `0x41` lights A and G. In 8-segment mode, setting it to `0x80` lights only the decimal point. In 16-segment mode, addresses 192 and 193 control character 0: byte `0x01` at 192 lights A1, and byte `0x02` at 193 lights G2.

Memory can be set to 128, 192, or 256 bytes. The final 64 bytes are reserved for display output, leaving the rest available for programs and data. Resizing preserves cells that remain in range and drops cells above the new size. Addresses outside the selected memory size are rejected when assembling.

Memory cells can be edited directly; valid changes take effect immediately, including while a program is running. They can be viewed as hexadecimal bytes, decimal integers, or opcodes. Opcode view shows mnemonics at recognized instruction positions and keeps operands in hexadecimal.

The clock-speed slider covers 1-20 steps per second. The custom field accepts whole-number speeds from 1-1000 steps per second.

## Demos and saves

Choose a demo program to see examples for display output, a looping counter, RGB colors, and register arithmetic. Demos use the current display-memory address, so they work at each memory size.

Save code or a full memory/CPU state using the save controls. Saves are stored in browser cookies for one year, with up to eight items. Cookie access may be blocked when opening the page as a `file://` URL; use a localhost or HTTPS web server for saves.

## Tests

Run the CPU instruction tests with `node --test`.
