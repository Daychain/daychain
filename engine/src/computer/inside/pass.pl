# Lets time go by for the product, as fast as it can follow: pass.pl SECONDS. It
# stops at every whole minute, because much is planned for one. Of more than a
# day only the last one is lived through; what lies before is jumped over.
use strict;
use warnings;
use POSIX ();

my ($seconds) = @ARGV;
my $n = 1e9;
sub now {
    my $facts = "\0" x 16;
    syscall((POSIX::uname())[4] eq 'x86_64' ? 228 : 113, 0, $facts);
    my ($s, $ns) = unpack 'q2', $facts;
    return $s + $ns / $n;
}
open my $file, '+<:raw', '/volume/clock/offset' or die "$!\n";
sysread $file, my $facts, 24;
my ($date, $gone) = unpack 'q3', $facts;
sub put { sysseek $file, 0, 0; syswrite($file, pack 'q3', $date, $gone, $_[0]) == 24 or die "$!\n" }

my $end = $gone + $seconds * $n;
$gone = $end - 86400 * $n if $seconds > 86400;
my ($step) = grep { $_ == 30 || ($end - $gone) / $n / $_ <= 1200 } 1, 2, 3, 5, 10, 15, 30;
# Whoever waits looks at the clock once a second until then.
put(1);
select undef, undef, undef, 1.05;
while ($gone < $end) {
    my $shown = now() * $n + $date + $gone;
    $gone += (int($shown / $n / $step) + 1) * $step * $n - $shown;
    $gone = $end if $gone > $end;
    put(1);
    select undef, undef, undef, 0.02;
}
put(0);
