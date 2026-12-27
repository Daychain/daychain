# Carries TCP connections between the engine and the loopback interface of a
# computer over standard input and output. The computer needs no network for it.
#
# Every frame is a 1-byte type, a 4-byte stream id and a 4-byte length, then data:
#   P  the port the outgoing proxy listens on, or 0 (sent once, first)
#   O  open a stream. From the engine the data is the port to connect to.
#   W  the other side may send this many more bytes. The first one means connected.
#   D  data     E  no more data     R  closed or refused
# Ids from the engine are odd, ids from here are even.
use strict;
use warnings;
use Errno qw(EAGAIN EINPROGRESS EINTR);
use Fcntl;
use Socket qw(:DEFAULT inet_pton pack_sockaddr_in6);

use constant { WINDOW => 262144, BACKLOG => 1048576, MOST_OUTGOING => 64 };

my ($in, $out, $next, $outgoing, %streams) = ('', '', 2, 0);

sub frame {
    my ($type, $id, $data) = @_;
    $out .= pack('a N N', $type, $id, length $data) . $data;
}

sub unblock { fcntl $_[0], F_SETFL, fcntl($_[0], F_GETFL, 0) | O_NONBLOCK }

sub drop {
    my ($stream, $tell) = @_;
    close $stream->{socket} if $stream->{socket};
    $outgoing-- if $stream->{outgoing};
    delete $streams{ $stream->{id} };
    frame('R', $stream->{id}, '') if $tell;
}

# Tries 127.0.0.1, then ::1, because some servers listen on only one of them.
sub dial {
    my ($stream) = @_;
    while (my $family = shift @{ $stream->{families} }) {
        my $address = $family == AF_INET
            ? pack_sockaddr_in($stream->{port}, inet_pton(AF_INET, '127.0.0.1'))
            : pack_sockaddr_in6($stream->{port}, inet_pton(AF_INET6, '::1'));
        socket my $socket, $family, SOCK_STREAM, 0 or next;
        unblock($socket);
        next unless connect($socket, $address) || $! == EINPROGRESS;
        @$stream{qw(socket connecting)} = ($socket, 1);
        return;
    }
    drop($stream, 1);
}

sub receive {
    my ($type, $id, $data) = @_;
    if ($type eq 'O') {
        my $stream = $streams{$id} = { id => $id, port => unpack('N', $data), out => '', credit => 0 };
        $stream->{families} = [ AF_INET, AF_INET6 ];
        return dial($stream);
    }
    my $stream = $streams{$id} or return;
    if ($type eq 'D') { $stream->{out} .= $data }
    elsif ($type eq 'W') { $stream->{credit} += unpack 'N', $data }
    elsif ($type eq 'E') { $stream->{finishing} = 1; settle($stream) }
    elsif ($type eq 'R') { drop($stream, 0) }
}

# Passes on the end of data, and forgets the stream once both sides are done.
sub settle {
    my ($stream) = @_;
    return if $stream->{connecting} || length $stream->{out} || !$stream->{finishing};
    shutdown $stream->{socket}, 1 unless $stream->{finished}++;
    drop($stream, 0) if $stream->{ended};
}

sub writable {
    my ($stream) = @_;
    if ($stream->{connecting}) {
        if (unpack 'i', getsockopt $stream->{socket}, SOL_SOCKET, SO_ERROR) {
            close $stream->{socket};
            return dial($stream);
        }
        $stream->{connecting} = 0;
        frame('W', $stream->{id}, pack 'N', WINDOW);
        return settle($stream);
    }
    my $wrote = syswrite $stream->{socket}, $stream->{out};
    if (!defined $wrote) {
        drop($stream, 1) unless $! == EAGAIN || $! == EINTR;
        return;
    }
    substr $stream->{out}, 0, $wrote, '';
    frame('W', $stream->{id}, pack 'N', $wrote);
    settle($stream);
}

sub readable {
    my ($stream) = @_;
    my $want = $stream->{credit} < 65536 ? $stream->{credit} : 65536;
    my $data;
    my $read = sysread $stream->{socket}, $data, $want;
    if (!defined $read) {
        drop($stream, 1) unless $! == EAGAIN || $! == EINTR;
    }
    elsif ($read == 0) {
        $stream->{ended} = 1;
        frame('E', $stream->{id}, '');
        settle($stream);
    }
    else {
        $stream->{credit} -= $read;
        frame('D', $stream->{id}, $data);
    }
}

$SIG{PIPE} = 'IGNORE';
unblock($_) for *STDIN, *STDOUT;

my $listener;
if (@ARGV && $ARGV[0] eq 'proxy') {
    socket $listener, AF_INET, SOCK_STREAM, 0 or die "socket: $!\n";
    bind $listener, pack_sockaddr_in(0, inet_pton(AF_INET, '127.0.0.1')) or die "bind: $!\n";
    listen $listener, 64 or die "listen: $!\n";
    unblock($listener);
}
frame('P', 0, pack 'N', $listener ? (unpack_sockaddr_in(getsockname $listener))[0] : 0);

while (1) {
    my ($reads, $writes) = ('', '');
    vec($reads, fileno STDIN, 1) = 1;
    vec($writes, fileno STDOUT, 1) = 1 if length $out;
    vec($reads, fileno $listener, 1) = 1 if $listener && $outgoing < MOST_OUTGOING;
    for my $stream (values %streams) {
        my $number = fileno $stream->{socket};
        vec($writes, $number, 1) = 1 if $stream->{connecting} || length $stream->{out};
        vec($reads, $number, 1) = 1
            if !$stream->{connecting} && !$stream->{ended} && $stream->{credit} > 0 && length $out < BACKLOG;
    }
    next if select($reads, $writes, undef, undef) < 0;

    # Existing streams first: a new one could reuse a descriptor number.
    for my $id (keys %streams) {
        my $stream = $streams{$id};
        my $number = fileno $stream->{socket};
        my ($read, $write) = (vec($reads, $number, 1), vec($writes, $number, 1));
        writable($stream) if $write;
        readable($stream) if $read && $streams{$id};
    }
    if ($listener && vec($reads, fileno $listener, 1) && accept my $socket, $listener) {
        unblock($socket);
        my $id = $next;
        $next += 2;
        $outgoing++;
        $streams{$id} = { id => $id, socket => $socket, out => '', credit => 0, outgoing => 1 };
        frame('O', $id, '');
        frame('W', $id, pack 'N', WINDOW);
    }
    if (vec($reads, fileno STDIN, 1)) {
        my $read = sysread STDIN, $in, 262144, length $in;
        exit 0 if defined $read && $read == 0;
        my $at = 0;
        while (length($in) - $at >= 9) {
            my ($type, $id, $length) = unpack 'a N N', substr $in, $at, 9;
            last if length($in) - $at - 9 < $length;
            receive($type, $id, substr $in, $at + 9, $length);
            $at += 9 + $length;
        }
        substr $in, 0, $at, '';
    }
    if (length $out) {
        my $wrote = syswrite STDOUT, $out, 262144;
        if (defined $wrote) { substr $out, 0, $wrote, '' }
        elsif ($! != EAGAIN && $! != EINTR) { exit 0 }
    }
}
