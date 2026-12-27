# Finds out what the set-up of a computer works from and what it makes. Runs in
# the working directory, as the user of the product.
#
#   mark                 before the set-up: gives every file and folder of the
#                        project the access time 0. Prints a time that every later
#                        change is at or after, and 1 when reading leaves a trace
#                        on this disk, or 0.
#   report SINCE HOME    after it: takes the paths of the project over standard
#                        input, ends with a NUL each, and prints pairs of a word
#                        and a path in the same way:
#                          read      a file that was read, or a folder that was listed
#                          changed   a file that was written to or got other rights
#                          gone      is not there any more
#                          made      is new: "work/...", "home/..." or "tmp/...", only the topmost
use strict;
use warnings;

my ($what, $since, $home) = @ARGV;
$| = 1;

sub names {
    my ($folder) = @_;
    opendir my $handle, $folder or die "$folder: $!\n";
    return grep { $_ ne '.' && $_ ne '..' } readdir $handle;
}

sub unread { my @facts = lstat $_[0]; utime 0, $facts[9], $_[0] or die "$_[0]: $!\n" }

if ($what eq 'mark') {
    my @all = ('.');
    for (my $at = 0; $at < @all; $at++) {
        push @all, map { "$all[$at]/$_" } names($all[$at]) if !-l $all[$at] && -d _;
    }
    # The time of a link itself cannot be set, so the engine counts every link as read.
    @all = grep { !-l $_ } @all;
    unread($_) for @all;

    names('.');
    my $trace = (lstat '.')[8] != 0;
    my ($file) = grep { -f $_ && -s _ } @all;
    if (defined $file) {
        open my $handle, '<', $file or die "$file: $!\n";
        sysread $handle, my $ignored, 1;
        $trace &&= (lstat $file)[8] != 0;
        unread($file);
    }
    unread('.');

    # Times of files are only compared by the second, and run a few milliseconds behind the clock.
    my $now = time;
    select undef, undef, undef, 0.02 until time > $now;
    select undef, undef, undef, 0.02;
    print $now + 1, ' ', $trace ? 1 : 0, "\n";
    exit 0;
}

binmode STDIN;
binmode STDOUT;
local $/ = "\0";
chomp(my @known = <STDIN>);
my %known = map { $_ => 1 } @known;
my @folders = ('.');
sub tell_of { print "$_[0]\0$_[1]\0" }

for my $path ('.', @known) {
    my @facts = lstat $path or do { tell_of('gone', $path); next };
    if (-d _) { push @folders, $path if $path ne '.' }
    elsif ($facts[10] >= $since) { tell_of('changed', $path) }
    tell_of('read', $path) if $facts[8] != 0;
}
# Only now, because looking into a folder leaves a trace too.
for my $folder (@folders) {
    for my $name (names($folder)) {
        my $path = $folder eq '.' ? $name : "$folder/$name";
        tell_of('made', "work/$path") if !$known{$path};
    }
}
tell_of('made', "home/$_") for names($home);
tell_of('made', "tmp/$_") for names('/tmp');
