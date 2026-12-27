# Prepares the disk of one computer, then watches how much of it is used. Runs in
# a container of its own that product code cannot reach.
#
# Prints "ready", and later at most one of these, after which it ends:
#   full N        the computer uses N MB, which is more than it may
#   files N       it has N files, which is more than it may
#   low N         only N MB are left on the disk that all containers share
#   unreadable    part of it cannot be measured
# It also ends when standard input closes, so it never outlives the engine.
use strict;
use warnings;
use Errno;
use POSIX ();

my ($limit, $reserve, $most_files) = @ARGV;
my $megabyte = 1048576;
$| = 1;

sub finish { print "@_\n"; exit 0 }

# Bytes left on the disk that holds the volume.
sub left {
    my ($path, $facts) = ('/volume', '');
    vec($facts, 127, 8) = 0;
    my $statfs = (POSIX::uname())[4] eq 'x86_64' ? 137 : 43;
    syscall($statfs, $path, $facts) == 0 or die "statfs: $!\n";
    my @facts = unpack 'q5', $facts;
    return $facts[1] * $facts[4];
}

sub check_left {
    my ($needed) = @_;
    my $left = left();
    finish('low', int($left / $megabyte)) if $left < $needed * $megabyte;
    return $left;
}

sub engine_gone {
    my ($seconds) = @_;
    vec(my $ready = '', fileno STDIN, 1) = 1;
    return select($ready, undef, undef, $seconds) > 0 && !sysread STDIN, my $ignored, 1024;
}

# Adds up every file. Whatever cannot be read may hide something, so it ends the computer.
# It looks through /look, the same volume without the right to write: that way it
# leaves no trace in the access times, by which setup.pl tells what a set-up read.
sub measure {
    my ($blocks, $files, %linked) = (0, 0);
    my @waiting = ('/look');
    while (defined(my $directory = pop @waiting)) {
        opendir my $handle, $directory or do {
            next if $!{ENOENT} || $!{ENOTDIR};
            finish('unreadable');
        };
        while (defined(my $name = readdir $handle)) {
            next if $name eq '.' || $name eq '..';
            my @facts = lstat "$directory/$name" or do {
                next if $!{ENOENT} || $!{ENOTDIR};
                finish('unreadable');
            };
            finish('files', $files) if ++$files > $most_files;
            check_left($reserve) if $files % 2000 == 0;
            my $folder = -d _;
            push @waiting, "$directory/$name" if $folder;
            next if !$folder && $facts[3] > 1 && $linked{ $facts[1] }++;
            $blocks += $facts[12];
        }
    }
    my $used = $blocks * 512;
    finish('full', int($used / $megabyte)) if $used > $limit * $megabyte;
    return $used;
}

for my $tool (qw(sh tar sleep head)) {
    grep { -x "$_/$tool" } split /:/, $ENV{PATH} or die "missing $tool\n";
}
for (qw(work home tmp)) {
    mkdir "/volume/$_" or die "$_: $!\n";
    chown 1000, 1000, "/volume/$_" or die "$_: $!\n";
}
# Belongs to root, and the computer sees it read-only: product code can read what day it is and cannot choose it.
mkdir '/volume/clock' or die "clock: $!\n";
my $left_then = check_left($reserve + $limit);
print "ready\n";

# Counting every file takes time, so it is done when the space that disappeared
# since the last count could be too much, and otherwise now and then.
my ($used, $next) = (0, 0);
until (engine_gone(0.25)) {
    my $left = check_left($reserve);
    next if $used + $left_then - $left <= $limit * $megabyte && time < $next;
    my $started = time;
    $left_then = $left;
    $used = measure();
    $next = time + 10 + 10 * (time - $started);
}
