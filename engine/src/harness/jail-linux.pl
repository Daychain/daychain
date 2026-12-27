# Puts a fence around itself and then becomes the program it is given, so that
# neither the program nor anything it starts can take the fence down again.
# jail-linux.ts decides what goes in: the number of prctl on this processor, the
# filter for system calls, then rules up to a "--", then the command.
use strict;
use warnings;
use Errno;

# These have the same number on every processor.
use constant { CLOSE_RANGE => 436, CREATE_RULESET => 444, ADD_RULE => 445, RESTRICT_SELF => 446 };

sub refuse {
    print STDERR "The program was not started, because the fence around it could not be made ($_[0]: $!).\n";
    exit 78;
}

sub must {
    my ($number, @values) = @_;
    my $got = syscall $number, @values;
    refuse("system call $number") if $got == -1;
    return $got;
}

my ($prctl, $filter) = (shift() + 0, pack 'H*', shift);

# Nothing the engine has open comes along.
must(CLOSE_RANGE, 3, 0xffffffff, 0);

# What Landlock can forbid grows with the kernel. Everything it knows is forbidden, and the rules give back.
my $abi = must(CREATE_RULESET, 0, 0, 1);
my $change = (1 << ($abi < 5 ? 15 : 16)) - 1;
my %rights = (read => 0b1101, write => $change);
my $onfile = $change & 0b1100000000000111;
my $ruleset = must(CREATE_RULESET, pack('QQQ', $change, 0b11, $abi < 6 ? 0 : 0b11), 24, 0);

sub allow {
    my ($kind, $path) = @_;
    # Only names the file, so it needs no right to read it.
    if (!sysopen my $file, $path, 0x200000) { $!{ENOENT} or refuse($path) }
    else {
        must(ADD_RULE, $ruleset, 1, pack('Ql', -d $path ? $rights{$kind} : $rights{$kind} & $onfile, fileno $file), 0);
        return $file;
    }
}

while ((my $rule = shift) ne '--') {
    my ($kind, $what) = split /=/, $rule, 2;
    if ($kind eq 'port') { must(ADD_RULE, $ruleset, 2, pack('QQ', 0b10, $what), 0) }
    else { allow($kind, $what) }
}
# This one stays open in the program, because a rule holds on to one file, and /proc would make another when memory gets short.
$^F = 255;
my $itself = allow('read', "/proc/$$");

# The filter lets the program believe that it changed the rights of a file, so they have to be right from the start.
umask 077;
must($prctl, 38, 1, 0, 0, 0);
must(RESTRICT_SELF, $ruleset, 0);
my $program = pack 'S x6 P', length($filter) / 8, $filter;
must($prctl, 22, 2, $program);
{ exec { $ARGV[0] } @ARGV }
print STDERR "$ARGV[0] could not be started: $!.\n";
exit 127;
