# HACK-8
A simple 8 bit CPU emulator. built in javascript. runs in a browser. avaliable at [https://hack-8.msdhaliwal.in](https://hack-8.msdhaliwal.in).

## Instructions

1. `HLT` - halt the CPU
2. `LDI n` - load immediate value n into register A
3. `STA n` - store value from register A into memory at n
4. `LDA n` - load value from memory at n into register A
5. `LDB n` - load value from memory at n into register B
6. `ADD` - add value from register B to register A
7. `SUB` - subtract value from register B from register A
8. `ADDI n` - add immediate value n to register A
9. `SUBI n` - subtract immediate value n from register A
10. `TAB` - transfer value from register A to register B
11. `JMP n` - jump to instruction at memory address n
12. `JZ n` - jump to instruction at memory address n if register A is zero
13. `JNZ n` - jump to instruction at memory address n if register A is not zero
14. `STX n` - store value from register A into memory at address n + register B (indexed store)
15. `LDX n` - load value from memory at address n + register B into register A (indexed load)
16. `INCB n` - increment register B by n
17. `DECB n` - decrement register B by n
18. `SWP` - swap values between register A and register B
19. `NAND` - bitwise NAND operation between register A and register B, result stored in register A
20. `NOR` - bitwise NOR operation between register A and register B, result stored in register A
21. `SHR` - shift register A right by 1 bit
22. `SHL` - shift register A left by 1 bit
23. `PUSH n` - push value n (register A if n is 0) onto the stack
24. `POP` - pop value from the stack into register A
25. `CALL n` - move to instruction at memory address n (push return address onto stack)
26. `RET` - return to address popped from the stack

## Displays and memory

Choose an RGB pixel matrix, direct-control 7-segment and 8-segment displays, a 16-segment display, or A/B register meters. Segment modes use the same final 64 display-memory bytes as the matrix. A set bit lights its corresponding segment; a cleared bit turns it off.

Memory is fixed at 256 bytes. Addresses `0-191` hold programs and data (up to 96 two-byte instructions); the final 64 bytes, addresses `192-255`, are reserved for display output.

- **7-segment:** 64 characters, one byte per character. Character `n` (zero-based) is at `start + n`. Bits map as `0=A, 1=B, 2=C, 3=D, 4=E, 5=F, 6=G`; bit 7 is unused.
- **8-segment:** Same addresses and bit assignments as 7-segment, plus bit 7 controls the decimal point.
- **16-segment:** 32 characters, two bytes per character. Character `n` uses the low byte at `start + 2n` and high byte at `start + 2n + 1`. Low-byte bits map as `0=A1, 1=A2, 2=B, 3=C, 4=D2, 5=D1, 6=E, 7=F`. High-byte bits map as `0=G1, 1=G2, 2=H, 3=I, 4=J, 5=K, 6=L, 7=M`.

For example, with 256 bytes of memory, the display starts at address 192. In 7/8-segment mode, address 192 is character 0; setting it to `0x41` lights A and G. In 8-segment mode, setting it to `0x80` lights only the decimal point. In 16-segment mode, addresses 192 and 193 control character 0: byte `0x01` at 192 lights A1, and byte `0x02` at 193 lights G2.

Memory cells can be edited directly; valid changes take effect immediately, including while a program is running. They can be viewed as hexadecimal bytes, decimal integers, or opcodes. Opcode view shows mnemonics at recognized instruction positions and keeps operands in hexadecimal.

The clock-speed slider covers 1-20 steps per second. The custom field accepts whole-number speeds from 1-1000 steps per second. While running, the measured-speed readout reports completed CPU steps per second over one-second intervals; it shows `Measuring...` before the first sample and `Stopped` when paused or halted.

## Input and controls (MMIO)

If you wire in the 2-byte keyboard and game-controller MMIO layout discussed for HACK-8, addresses 190-191 sit at the top of the non-display window (with the stack pointer starting below them):

190 (KEY): Full 8-bit key code (0-255), fed from a host-side queue so fast typing does not waste RAM.
191 (STATUS): Bit 7 (0x80) is READY (unread key in 190); bits 6-0 carry live game controls (UP, DOWN, LEFT, RIGHT, SPACE, A, B). Writing a value with bit 7 cleared acknowledges the current key without wiping held buttons.

## Demos and saves

The demo picker includes two display programs and automatically selects the matching output:

- **Rainbow color sweep:** loops through all 64 RGB matrix pixels and shifts the color for each frame. It uses addresses 180-181 for color data and writes pixels starting at 192.
- **Spinning ring:** rotates a lit segment around a 7-segment character at address 192. The demo picker selects the direct-control 7-segment display.

Save code or a full memory/CPU state using the save controls. Saves are stored in browser cookies for one year, with up to eight items. Saves created with a non-256-byte configuration cannot be restored by this fixed-memory version. Cookie access may be blocked when opening the page as a `file://` URL; use a localhost or HTTPS web server for saves.

## Tests

Run the CPU instruction tests with `node --test`.

## Syntax guide

### Basics
- One instruction per line: `NAME number`. Names can be upper or lower case.
- `;` starts a comment.
- Numbers are 0 to 255. Hex (`0xC0`) and binary (`0b1010`) work.
- A missing number means 0, except `INCB` and `DECB`, where it means 1. Jumps need a target.
- Each instruction takes 2 bytes.

### Labels
Write `:name` on its own line, then use the name with `JMP`, `JZ`, `JNZ` or `CALL`.
Labels are case-sensitive. Names use letters, digits and `_`, and cannot start with a digit.

### Registers and flag
A is the main register and B is the helper. Z is 1 when the last result was 0:
B after `INCB` or `DECB`, otherwise A. Jumps and stack instructions (except `POP`) leave Z alone.

### Memory map
| Address | Use |
|---|---|
| 0-189 | program, data and stack (stack grows down from 189) |
| 190 | key code |
| 191 | bit 7: key ready. Bits 6-0: up, down, left, right, space, A, B held |
| 192-255 | 8x8 screen, row by row |

Screen colour byte: `RRRGGGBB`. 224 is red, 28 green, 3 blue, 255 near white.

### Instructions
`n` is a value, `x` is an address.

| Instruction | Effect |
|---|---|
| HLT | stop |
| LDI n | A = n |
| LDA x / LDB x | A / B = memory[x] |
| STA x | memory[x] = A |
| LDX x / STX x | load / store A at address x + B |
| ADD / SUB | A = A + B / A - B |
| ADDI n / SUBI n | A = A + n / A - n |
| TAB | B = A |
| SWP | swap A and B |
| INCB n / DECB n | B = B + n / B - n (n is 1 if left out) |
| NAND / NOR | A = NOT (A AND B) / NOT (A OR B) |
| SHL / SHR | shift A left / right by one bit |
| JMP x | jump |
| JZ x / JNZ x | jump if Z is 1 / 0 |
| PUSH / PUSH n | push A / push the number n |
| POP | A = top of stack |
| CALL x / RET | call a subroutine / return |

All results wrap around within 0-255.

### Examples
Count down:

    LDI 5
    :loop
    STA 192
    SUBI 1
    JNZ loop
    HLT

Fill the screen red:

    LDI 0
    TAB
    :fill
    LDI 224
    STX 192
    INCB
    LDI 64
    SUB        ; 64 - B, zero when done
    JNZ fill
    HLT

Subroutine:

    LDI 28
    CALL paint
    HLT
    :paint
    STA 192
    STA 199
    RET

Reading address 190 uses up the key.

Wait for a key and show its code as a colour:

    :wait
    LDA 190
    JZ wait
    STA 192
    HLT