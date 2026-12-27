# Copies what a set-up made from /from to /to, two volumes of computers. Runs in a
# container of its own, before anything of the project runs beside it.
#
#   copy.pl WORKERS [NEEDED]    paths over standard input, each ending with a NUL.
#
# With NEEDED the volume /to is new and still belongs to root: it is handed to the
# product's user first, and nothing is copied unless that many MB are free on it.
use strict;
use warnings;
use POSIX ();

my ($workers, $reserve) = @ARGV;
my $user = 1000;

if (defined $reserve) {
    vec(my $facts = '', 127, 8) = 0;
    my $path = '/to';
    syscall((POSIX::uname())[4] eq 'x86_64' ? 137 : 43, $path, $facts) == 0 or die "statfs: $!\n";
    my @facts = unpack 'q5', $facts;
    die "Too little space is left.\n" if $facts[4] * $facts[1] < $reserve * 1048576;
    chown $user, $user, '/to' or die "/to: $!\n";
    $) = "$user $user";
    POSIX::setgid($user) && POSIX::setuid($user) or die "Could not become the user of the product: $!\n";
}

local $/ = "\0";
chomp(my @paths = <STDIN>);

# A folder is made here and its entries are shared out, so that one with
# thousands of packages keeps every worker busy.
my (@alone, @folders);
for my $path (@paths) {
    my $parent = '';
    for my $name (split m{/}, $path =~ m{^(.*)/} ? $1 : '') {
        $parent .= "/$name";
        next if !-l "/to$parent" && -d _;
        mkdir "/to$parent" or die "/to$parent: $!\n";
    }
    if (-l "/from/$path" || !-d _) { push @alone, $path; next }
    mkdir "/to/$path" or die "/to/$path: $!\n";
    push @folders, $path;
    opendir my $handle, "/from/$path" or die "/from/$path: $!\n";
    push @alone, map { "$path/$_" } grep { $_ ne '.' && $_ ne '..' } readdir $handle;
}

my %running;
sub done {
    my $child = wait;
    delete $running{$child};
    die "cp failed.\n" if $?;
}
my %batch;
for my $path (@alone) {
    my ($parent) = $path =~ m{^(.*)/};
    push @{ $batch{$parent} }, $path;
}
for my $parent (sort keys %batch) {
    my @left = @{ $batch{$parent} };
    while (my @some = splice @left, 0, 50) {
        done() if keys %running >= $workers;
        my $child = fork // die "fork: $!\n";
        if (!$child) { exec 'cp', '-a', '--', (map { "/from/$_" } @some), "/to/$parent/" or POSIX::_exit(127) }
        $running{$child} = 1;
    }
}
done() while keys %running;

for my $path (reverse @folders) {
    my @facts = stat "/from/$path";
    chmod $facts[2] & 07777, "/to/$path" or die "/to/$path: $!\n";
    utime $facts[8], $facts[9], "/to/$path" or die "/to/$path: $!\n";
}
print "copied\n";
