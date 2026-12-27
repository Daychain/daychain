# Takes every mail that the product sends, whoever it is for, and prints it for
# the engine: its length on a line, then the mail. Nothing leaves the computer.
use strict;
use warnings;
use IO::Socket::INET;

my $door = IO::Socket::INET->new(LocalAddr => '127.0.0.1', LocalPort => $ARGV[0], Listen => 16, ReuseAddr => 1) or die "$!\n";
$SIG{CHLD} = 'IGNORE';
# Whoever holds the one letter in here may print.
pipe my $take, my $give or die "$!\n";
syswrite $give, 'x';
syswrite STDOUT, "ready\n";
while (my $guest = $door->accept) {
    next if fork;
    my @to;
    my $say = sub { print $guest "$_[0]\r\n" };
    my $hear = sub { my $line = <$guest>; defined $line or exit; $line =~ s/\r?\n$//; $line };
    $say->('220 mail');
    while (1) {
        my $line = $hear->();
        if ($line =~ /^EHLO/i) { $say->($_) for '250-mail', '250-AUTH PLAIN LOGIN', '250-8BITMIME', '250 SMTPUTF8' }
        elsif ($line =~ /^AUTH LOGIN\s*$/i) { $say->('334 VXNlcm5hbWU6'); $hear->(); $say->('334 UGFzc3dvcmQ6'); $hear->(); $say->('235 ok') }
        elsif ($line =~ /^AUTH LOGIN/i) { $say->('334 UGFzc3dvcmQ6'); $hear->(); $say->('235 ok') }
        elsif ($line =~ /^AUTH PLAIN\s*$/i) { $say->('334 '); $hear->(); $say->('235 ok') }
        elsif ($line =~ /^AUTH/i) { $say->('235 ok') }
        elsif ($line =~ /^RCPT TO:\s*<([^>]*)>/i) { push @to, $1; $say->('250 ok') }
        elsif ($line =~ /^DATA/i) {
            $say->('354 go on');
            my $mail = 'To: ' . join(', ', @to) . "\n";
            while ((my $part = $hear->()) ne '.') { $part =~ s/^\.//; $mail .= "$part\n" if length $mail < 1 << 20 }
            sysread $take, my $turn, 1;
            my $all = length($mail) . "\n" . $mail;
            while (length $all) { my $sent = syswrite STDOUT, $all; defined $sent or exit; substr $all, 0, $sent, '' }
            syswrite $give, 'x';
            @to = ();
            $say->('250 kept');
        }
        elsif ($line =~ /^QUIT/i) { $say->('221 bye'); exit }
        else { $say->($line =~ /^(?:HELO|MAIL|RSET|NOOP)/i ? '250 ok' : '502 not here') }
    }
}
