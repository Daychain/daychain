# Runs one command inside a computer and owns every process it starts.
#
# Standard input carries, in order:
#   4-byte length, then NUL-separated fields: nonce, directory, argument count,
#   the arguments, then NAME=value settings
#   4-byte length, then the bytes the command reads as its standard input
# After that it stays open. When it closes, the command is stopped, so a command
# never outlives the engine that asked for it.
#
# The last thing written to standard error is a report the engine recognises by
# its nonce. A missing report means this process was killed.
use strict;
use warnings;
use POSIX qw(:sys_wait_h);

sub take {
    my ($length) = @_;
    my $bytes = '';
    while (length $bytes < $length) {
        my $want = $length - length $bytes;
        sysread(STDIN, $bytes, $want < 65536 ? $want : 65536, length $bytes) or exit 125;
    }
    return $bytes;
}

sub counter {
    my ($file, $name) = @_;
    open my $handle, '<', "/sys/fs/cgroup/$file" or return 0;
    while (my $line = <$handle>) { return $1 if $line =~ /^$name (\d+)/ }
    return 0;
}

my ($nonce, $directory, $count, @rest) = split /\0/, take(unpack 'N', take(4)), -1;
my @command = splice @rest, 0, $count;

open my $input, '+>', undef or die "Could not create a temporary file: $!\n";
my $remaining = unpack 'N', take(4);
while ($remaining > 0) {
    my $part = take($remaining < 65536 ? $remaining : 65536);
    syswrite($input, $part) == length $part or die "Could not store the command's input: $!\n";
    $remaining -= length $part;
}
sysseek $input, 0, 0;

# Orphaned grandchildren become our children, so none can escape by detaching.
my $prctl = (POSIX::uname())[4] eq 'x86_64' ? 157 : 167;
syscall($prctl, 36, 1, 0, 0, 0) == 0 or die "Could not take charge of the command's processes: $!\n";

my $kills = counter('memory.events', 'oom_kill');
my $refusals = counter('pids.events', 'max');

# Reserving disk space takes no time however much it is, so nobody could react to
# it. Refused like this, programs write instead, which can be measured. The rule
# also covers everything the command starts, and cannot be taken off again.
sub forbid_reserving {
    my ($system, $reserve) = (POSIX::uname())[4] eq 'x86_64' ? (0xC000003E, 285) : (0xC00000B7, 47);
    my $rules = join '', map { pack 'S C C L', @$_ }
        [0x20, 0, 0, 4], [0x15, 1, 0, $system], [0x06, 0, 0, 0x00050001],    # calls made for another processor type: refused
        [0x20, 0, 0, 0], [0x35, 0, 1, 0x40000000], [0x06, 0, 0, 0x00050026],    # the x32 calls: unknown
        [0x15, 0, 1, $reserve], [0x06, 0, 0, 0x0005005F],    # fallocate: not supported
        [0x06, 0, 0, 0x7FFF0000];    # everything else: as before
    my $program = pack 'S x![Q] P', length($rules) / 8, $rules;
    return syscall($prctl, 22, 2, $program, 0, 0) == 0;
}

my $main = fork;
defined $main or die "Could not start the command: $!\n";
if ($main == 0) {
    POSIX::setsid();
    for my $setting (@rest) {
        my ($name, $value) = split /=/, $setting, 2;
        $ENV{$name} = $value;
    }
    open STDIN, '<&', $input;
    if (!chdir $directory) {
        syswrite STDERR, "Could not enter $directory: $!\n";
        POSIX::_exit(126);
    }
    if (!forbid_reserving()) {
        syswrite STDERR, "Could not limit the command: $!\n";
        POSIX::_exit(126);
    }
    { no warnings 'exec'; exec { $command[0] } @command; }
    syswrite STDERR, "Could not run $command[0]: $!\n";
    POSIX::_exit(127);
}
$SIG{PIPE} = 'IGNORE';
$SIG{CHLD} = sub { };

my $status;

# Collects finished processes. True once none are left.
sub alone {
    my $pid;
    while (($pid = waitpid -1, WNOHANG) > 0) { $status = $? if $pid == $main }
    return $pid < 0;
}

sub descendants {
    my %children;
    opendir my $proc, '/proc' or return;
    for my $pid (grep { /^\d+$/ } readdir $proc) {
        open my $handle, '<', "/proc/$pid/stat" or next;
        my $stat = do { local $/; <$handle> };
        push @{ $children{$1} }, $pid if defined $stat && $stat =~ /^.*\) \S (\d+)/s;
    }
    my (@found, @queue);
    @queue = ($$);
    while (@queue) {
        my @next = @{ $children{ shift @queue } || [] };
        push @found, @next;
        push @queue, @next;
    }
    return @found;
}

sub pause { select undef, undef, undef, $_[0] }

# Freezes everything before killing it, so a process that keeps forking cannot
# stay ahead.
sub end_all {
    my $deadline = time + 4;
    until (alone()) {
        return 0 if time > $deadline;
        my %seen;
        for (1 .. 50) {
            my @new = grep { !$seen{$_}++ } descendants();
            last unless @new;
            kill STOP => @new;
        }
        kill KILL => keys %seen;
        pause(0.01);
    }
    return 1;
}

my $stopping = 0;
until ($stopping) {
    alone();
    last if defined $status;
    vec(my $ready = '', fileno STDIN, 1) = 1;
    if (select($ready, undef, undef, 0.2) > 0) {
        $stopping = 1 unless sysread STDIN, my $ignored, 1024;
    }
}
if ($stopping) {
    kill TERM => descendants();
    for (1 .. 50) {
        last if alone();
        pause(0.02);
    }
}
my $ended = end_all();
my ($kind, $code) = !$ended ? ('stuck', 0) : $status & 127 ? ('signal', $status & 127) : ('exit', $status >> 8);
$kills = counter('memory.events', 'oom_kill') - $kills;
$refusals = counter('pids.events', 'max') - $refusals;
syswrite STDERR, "\0daychain $nonce $kind $code $kills $refusals\0";
