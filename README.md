# HACK-8
A simple 8 bit CPU emulator. built in javascript. runs in a browser.

## Specifications
2 registers
256 bytes of memory (192-255 are for the screen)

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

## Disclaimer

The boilerplate html parts of this projects were AI generated. The CPU emulator code was written by me.