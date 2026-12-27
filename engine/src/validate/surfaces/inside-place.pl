# Does inside the computer what a person at a terminal does there: goes into a
# folder, runs a command, joins it to a few other programs, sends what it prints
# somewhere. It starts programs from a list of words and never a shell.
#
# The place is a folder of one check. Whatever is named here has to lie in it,
# also after every link on the way is followed.
#
#   make PLACE KEPT                creates both
#   stay PLACE KEPT                runs the commands, one after the other, for as long as the check takes
#   run PLACE KEPT WAIT ...        has it run something, see run_all. Waits so many seconds until it is there
#   end PLACE KEPT                 has it end
#   look PLACE PATH                says what is there
#   weigh PLACE PATH               says how much is in a file, see sums
#   spot PLACE PATH                makes the folders for a new file and says where it goes
#   change PLACE PATH TO           takes something away, or says who may use it
#   remove PLACE KEPT
#
# Answers on standard output with fields that each end in a NUL. What the
# commands print goes to the files "out" and "err" in KEPT. The product could
# write there too, so the answer says what the files have to be.
use strict;
use warnings;
use Cwd qw(realpath);
use Fcntl;
use File::Path qw(remove_tree);
use POSIX qw(:sys_wait_h :termios_h);
use Socket;

use constant {
    MOST_KEPT => 4194304,    # of each stream; the rest is read and counted
    UNHURRIED => 2097152,    # so much is read in small pieces, as by somebody who looks at it
    MOST_ENTRIES => 300,
};

sub say_fields { print map { "$_\0" } @_ }
sub refuse { say_fields('refused', $_[0]); exit 0 }

# Where a path really leads, or undef when that is not in the place.
sub inside {
    my ($place, $path) = @_;
    my $root = -l $place ? undef : realpath($place);
    my $real = defined $root ? realpath($path =~ m{^/} ? $path : "$place/$path") : undef;
    return defined $real && ($real eq $root || index($real, "$root/") == 0) ? $real : undef;
}

my $ticks = POSIX::sysconf(POSIX::_SC_CLK_TCK());
sub now { return (POSIX::times())[0] / $ticks }
sub pause { select undef, undef, undef, $_[0] }

sub put {
    my ($to, $bytes) = @_;
    my $sent = 0;
    while ($sent < length $bytes) { $sent += syswrite($to, $bytes, 262144, $sent) || return 0 }
    return 1;
}
sub take {
    my ($from, $length) = @_;
    my $bytes = '';
    while (length $bytes < $length) { sysread $from, $bytes, $length - length $bytes, length $bytes or exit 125 }
    return $bytes;
}

my ($mode, $place, @rest) = @ARGV;
if ($mode eq 'make') {
    mkdir $_, 0755 or refuse("The place could not be made: $!") for $place, $rest[0];
    say_fields('made', realpath($place));
}
elsif ($mode eq 'remove') { clear($_) for $place, $rest[0] }
elsif ($mode eq 'look') { look($rest[0]) }
elsif ($mode eq 'weigh') { weigh($rest[0]) }
elsif ($mode eq 'spot') { spot($rest[0]) }
elsif ($mode eq 'change') { change(@rest) }
elsif ($mode eq 'stay') { stay(@rest) }
elsif ($mode eq 'run') { hand_over(@rest) }
elsif ($mode eq 'end') { hand_over($rest[0], 0) }

sub look {
    my ($path) = @_;
    my $whole = $path =~ m{^/} ? $path : "$place/$path";
    my $real = inside($place, $path);
    if (!defined $real || !-e $real) {
        # A link that leads nowhere, or out of the place, is still something that is there.
        return say_fields('link', readlink $whole) if -l $whole;
        my $leads = realpath($whole);
        return say_fields(defined $leads && -e $leads ? 'outside' : 'nothing');
    }
    return say_fields('closed', $real) if !-r $real;
    return say_fields('file', $real, -s _) if -f _;
    return say_fields('other', $real) unless -d _;
    my (@found, @waiting);
    @waiting = ('');
    while (defined(my $folder = shift @waiting)) {
        opendir my $handle, "$real/$folder" or next;
        for my $name (sort grep { $_ ne '.' && $_ ne '..' } readdir $handle) {
            last if @found >= 2 * MOST_ENTRIES;
            my $at = "$real/$folder$name";
            my @facts = lstat $at;
            push @found, "$folder$name" . (-l _ ? ' ->' : -d _ ? '/' : ''), -f _ ? $facts[7] : '';
            # What Git keeps for itself says nothing to a person.
            push @waiting, "$folder$name/" if -d _ && $name ne '.git';
        }
    }
    say_fields('folder', $real, @found);
}

# With folders in it that were closed.
sub clear {
    my @folders = ($_[0]);
    while (defined(my $folder = shift @folders)) {
        next unless lstat $folder and -d _;
        chmod 0755, $folder;
        opendir my $handle, $folder or next;
        push @folders, map { "$folder/$_" } grep { $_ ne '.' && $_ ne '..' } readdir $handle;
    }
    remove_tree($_[0], { safe => 1, error => \my $ignored });
    unlink $_[0];
}

# A link is taken away itself, and never what it leads to.
sub change {
    my ($path, $to) = @_;
    my ($above, $name) = $path =~ m{^(.+)/([^/]+)$} ? ($1, $2) : ('.', $path);
    my $folder = inside($place, $above);
    defined $folder && lstat "$folder/$name" or refuse('There is nothing with that name in your place.');
    my $at = "$folder/$name";
    if ($to eq 'gone') {
        clear($at);
        lstat $at and refuse('It could not be taken away.');
    }
    else {
        refuse('That is a link. Name what it leads to.') if -l _;
        my %rights = (normal => [0644, 0755], runnable => [0755, 0755], read_only => [0444, 0555], closed => [0, 0]);
        chmod $rights{$to}[-d _ ? 1 : 0], $at or refuse("Its rights could not be changed: $!");
    }
    say_fields('changed', $at);
}

sub spot {
    my ($path) = @_;
    my @folders = split m{/}, $path;
    my $name = pop @folders;
    my $at = $place;
    for my $folder (@folders) {
        $at .= "/$folder";
        mkdir $at, 0755 or $!{EEXIST} or refuse("The folder $folder could not be made: $!");
        defined inside($place, $at) or refuse('That leads out of your place.');
    }
    refuse('There is a folder with that name.') if -d "$at/$name";
    refuse('That is a link. Take another name.') if -l "$at/$name";
    say_fields('spot', inside($place, $at) . "/$name");
}

# What is known of a text of any length, piece by piece. Only its beginning is held.
sub text { return { from => $_[0], start => '', bytes => 0, lines => 0, last => "\n" } }
sub add {
    my ($text, $part) = @_;
    my $room = MOST_KEPT - length $text->{start};
    if (!$text->{sum} && $room < length $part) { $text->{sum} = summing(); put($text->{sum}{to}, $text->{start}) }
    put($text->{sum}{to}, $part) if $text->{sum};
    $text->{start} .= $room < length $part ? substr($part, 0, $room) : $part if $room > 0;
    $text->{bytes} += length $part;
    $text->{lines} += $part =~ tr/\n//;
    $text->{last} = substr $part, -1;
}

# Bytes, line ends, whether it ends with one, and the SHA-256 of what is held and of all of it.
sub sums {
    my ($text) = @_;
    my $held = summing();
    put($held->{to}, $text->{start});
    my $start = sum($held);
    return ($text->{bytes}, $text->{lines}, $text->{last} eq "\n" ? 1 : 0, $start, $text->{sum} ? sum($text->{sum}) : $start);
}

# The small Perl that every image has cannot do this itself.
sub summing {
    pipe my $in, my $to or refuse("$!");
    pipe my $from, my $out or refuse("$!");
    my $pid = fork;
    defined $pid or refuse("No program could be started: $!");
    if ($pid == 0) {
        POSIX::dup2(fileno $in, 0);
        POSIX::dup2(fileno $out, 1);
        { no warnings 'exec'; exec 'sha256sum' or exec 'shasum', '-a', '256'; }
        POSIX::_exit(127);
    }
    return { to => $to, from => $from };
}
sub sum {
    my ($sum) = @_;
    close $sum->{to};
    my $line = readline $sum->{from};
    return defined $line && $line =~ /^([0-9a-f]{64})\b/ ? $1 : '';
}

sub weigh {
    my $real = inside($place, $_[0]);
    refuse('There is no such file in your place.') unless defined $real && -f $real;
    open my $file, '<', $real or refuse("It cannot be read: $!");
    my $text = text();
    while (sysread $file, my $part, 262144) { add($text, $part) }
    say_fields('weight', sums($text));
}

# One that stays runs all commands of a check. What a command leaves running is
# ended with whoever started it, so here it goes on until the check is over, as
# it does after a command in a terminal.
#
# The name of its door is no file on Linux, so that the product cannot put a
# door of its own in its place. Elsewhere there are only files.
sub door {
    my ($kept) = @_;
    chdir $kept or refuse("$!");
    socket my $door, PF_UNIX, SOCK_STREAM, 0 or refuse("$!");
    return ($door, pack_sockaddr_un($^O eq 'linux' ? "\0daychain$kept" : 'door'));
}

sub stay {
    my ($door, $name) = door(@_);
    bind $door, $name and listen $door, 5 or die "Nothing can be run in this place: $!\n";
    my %busy;
    $SIG{TERM} = sub { kill TERM => keys %busy; exit 0 };
    while (-d $place) {
        while ((my $pid = waitpid -1, WNOHANG) > 0) { delete $busy{$pid} }
        vec(my $ready = '', fileno $door, 1) = 1;
        next if select($ready, undef, undef, 0.5) <= 0 or !accept(my $guest, $door);
        my $pid = fork;
        next unless defined $pid;
        if ($pid == 0) {
            my ($words, $input) = map { take($guest, unpack 'N', take($guest, 4)) } 1, 2;
            if ($words eq '') { kill TERM => getppid; exit 0 }
            open STDOUT, '>&', $guest;
            close $guest;
            eval { run_all($input, split /\0/, $words, -1); 1 } or refuse("Nothing could be run: $@");
            exit 0;
        }
        $busy{$pid} = 1;
    }
}

sub hand_over {
    my ($kept, $wait, @words) = @_;
    my ($until, $there) = (now() + $wait);
    while (1) {
        ($there, my $name) = door($kept);
        last if connect $there, $name;
        return say_fields('nobody') if now() >= $until;
        pause(0.05);
    }
    my $input = do { local $/; <STDIN> } // '';
    put($there, pack 'N/a* N/a*', join("\0", @words), $input);
    while (sysread $there, my $part, 65536) { print $part }
}

# Both ends of a terminal window. Whoever asks becomes the one it belongs to.
sub window {
    my ($columns, $rows) = @_;
    my $linux = $^O eq 'linux';
    sysopen my $far, '/dev/ptmx', O_RDWR | O_NOCTTY or refuse("This computer has no terminal to give: $!");
    my ($name, $locked) = ($linux ? pack('I', 0) : "\0" x 128, pack('i', 0));
    if ($linux) {
        ioctl $far, 0x40045431, $locked;
        ioctl $far, 0x80045430, $name;
        $name = '/dev/pts/' . unpack 'I', $name;
    }
    else {
        ioctl $far, $_, 0 for 0x20007454, 0x20007452;
        ioctl $far, 0x40807453, $name;
        $name =~ s/\0.*//s;
    }
    POSIX::setsid();
    sysopen my $near, $name, O_RDWR or refuse("This computer has no terminal to give: $!");
    ioctl $near, $linux ? 0x540E : 0x20007461, 0;
    my $size = pack 'S4', $rows, $columns, 0, 0;
    ioctl $near, $linux ? 0x5414 : 0x80087467, $size;
    # It would put a carriage return before every line end, which the product did not print.
    my $manners = POSIX::Termios->new;
    $manners->getattr(fileno $near);
    $manners->setoflag($manners->getoflag & ~OPOST);
    $manners->setattr(fileno $near, TCSANOW);
    return ($far, $near);
}

# What is typed; the product's folder, the folder to run in (nothing for that of
# the product), where the output goes with the file for it, seconds until Ctrl-C
# (0 for never) and seconds until the end; then a count and the settings; then
# for every program the number of its words that belong to the product, a count
# and the words.
sub run_all {
    my ($input, $product, $folder, $to, $file, $interrupt, $limit, @list) = @_;
    my $kept = "$place.kept";
    my @settings = splice @list, 0, shift @list;
    my @programs;
    while (@list) {
        my ($own, $count) = splice @list, 0, 2;
        push @programs, { own => $own, words => [splice @list, 0, $count] };
    }
    # The product's command may be written the way it is started in its own folder.
    for my $program (@programs) {
        for my $word (@{ $program->{words} }[0 .. $program->{own} - 1]) {
            $word = "$product/$word" if $word =~ m{^[^/-].*[./]|^\.} && -e "$product/$word";
        }
    }

    my $within = $folder eq '' ? realpath($product) : inside($place, $folder);
    refuse('There is no such folder in your place.') unless defined $within && -d $within;
    chdir $within or refuse("Nobody can go into that folder: $!");

    my ($first, $last, $out_reader, $err_reader, $err_writer, $window);
    if ($to eq 'terminal') {
        my %size = (COLUMNS => 80, LINES => 24, map { /^(COLUMNS|LINES)=(\d{1,4})$/ } @settings);
        ($window, $first) = window(@size{qw(COLUMNS LINES)});
        ($last, $err_writer, $out_reader) = ($first, $first, $window);
        $ENV{TERM} ||= 'xterm-256color';
    }
    else {
        open $first, '+>', undef or refuse("What is typed cannot be kept: $!");
        put($first, $input);
        sysseek $first, 0, 0;
        pipe $err_reader, $err_writer or refuse("$!");
    }
    if ($to eq 'file') {
        my ($parent, $name) = $file =~ m{^(?:(.*)/)?([^/]+)$};
        my $real = defined $name ? inside($place, $parent // '.') : undef;
        refuse('The folder of that file is not in your place.') unless defined $real;
        sysopen $last, "$real/$name", O_WRONLY | O_CREAT | O_TRUNC | O_NOFOLLOW or refuse("That file cannot be written: $!");
    }
    elsif ($to eq 'full_disk') { open $last, '>', '/dev/full' or refuse('This computer cannot pretend that its disk is full.') }
    elsif ($to eq 'not_writable') { open $last, '<', '/dev/null' or refuse("$!") }
    elsif (!$window) {
        pipe $out_reader, $last or refuse("$!");
        if ($to eq 'closed_reader') { close $out_reader; undef $out_reader }
    }

    # All in one group, so that Ctrl-C reaches every one of them, as in a terminal.
    my ($group, $before, %running, @status) = (0, $first);
    for my $index (0 .. $#programs) {
        my ($next, $output);
        if ($index == $#programs) { $output = $last }
        else { pipe $next, $output or refuse("$!") }
        # Closed by itself when the program starts.
        pipe my $heard, my $missing or refuse("$!");
        my $pid = fork;
        defined $pid or refuse("No program could be started: $!");
        if ($pid == 0) {
            POSIX::setpgid(0, $group);
            if ($window) { local $SIG{TTOU} = 'IGNORE'; POSIX::tcsetpgrp(fileno $first, $group || $$) }
            $SIG{$_} = 'DEFAULT' for qw(PIPE INT TERM);
            for (@settings) {
                my ($name, $value) = split /=/, $_, 2;
                if (defined $value) { $ENV{$name} = $value } else { delete $ENV{$name} }
            }
            # Not opened anew, because that would refuse one that cannot be written to.
            my @ends = map { fileno $_ } $before, $output, $err_writer;
            POSIX::dup2($ends[$_], $_) for 0 .. 2;
            my @words = @{ $programs[$index]{words} };
            { no warnings 'exec'; exec { $words[0] } @words; }
            syswrite $missing, "$!";
            POSIX::_exit(127);
        }
        $group ||= $pid;
        POSIX::setpgid($pid, $group);
        close $missing;
        if (sysread $heard, my $why, 200) { $status[$index] = "missing $why" }
        $running{$pid} = $index;
        close $before if !$window || $index;
        close $output if $output != $last;
        $before = $next;
    }
    close $_ for grep { defined } $first, $last, $err_writer;
    $SIG{$_} = 'IGNORE' for qw(PIPE HUP);
    $SIG{TERM} = sub { kill KILL => -$group; POSIX::_exit(0) };

    my %stream = (out => text($out_reader), err => text($err_reader));
    # A line is typed when the product has said something and waits, or says nothing for a while.
    my @typing = $window ? map { /\n\z/ ? $_ : "$_\n" } split /(?<=\n)/, $input : ();
    my ($typed, $echo, $still, $closed) = ('', '', now(), 0);
    my ($began, $pressed, $late, $told, $ended, $quiet, $busy) = (now());
    while (1) {
        while ((my $pid = waitpid -1, WNOHANG) > 0) {
            my $index = delete $running{$pid};
            $status[$index] //= $? & 127 ? ('signal ' . ($? & 127)) : ('exit ' . ($? >> 8)) if defined $index;
        }
        my $passed = now() - $began;
        if (%running) {
            if ($interrupt && !$pressed && $passed >= $interrupt) {
                $pressed = $passed;
                if ($window) { put($window, "\x03") } else { kill INT => -$group }
            }
            if (!$told && ($passed >= $limit || ($pressed && $passed >= $pressed + 5))) { $late = 1; $told = $passed; kill TERM => -$group }
            if ($told && $passed >= $told + 1) { kill KILL => -$group }
            if ($window && !$told && !$pressed) {
                my $waited = now() - $still;
                my $said = $echo;
                $said =~ s/^\Q$typed\E// if $typed ne '';
                if (@typing && $waited > ($said =~ /\S/ ? 0.3 : 3)) {
                    put($window, my $line = shift @typing);
                    ($typed, $echo, $still) = ($line =~ s/\n\z//r, '', now());
                }
                elsif (!@typing && !$closed && !$interrupt && $waited > 5) { put($window, "\x04"); $closed = 1 }
            }
        }
        else {
            # Something it left behind may still hold the pipe, and may write on for ever or never again.
            $ended ||= now();
            last if !grep({ $_->{from} } values %stream) or $quiet && now() - $quiet > 0.3 or $busy = now() - $ended > 1.5;
        }

        my $slow = $to eq 'slow_reader' && %running;
        my $ready = '';
        for my $name (keys %stream) {
            next if !$stream{$name}{from} || ($name eq 'out' && $slow && $passed < 2);
            vec($ready, fileno $stream{$name}{from}, 1) = 1;
        }
        if (!length $ready) { pause(0.05); next }
        if (select($ready, undef, undef, 0.05) <= 0) { $quiet ||= now() if !%running; next }
        undef $quiet;
        for my $one (values %stream) {
            next unless $one->{from} && vec($ready, fileno $one->{from}, 1);
            my $gentle = %running && $one->{bytes} < UNHURRIED;
            # A reader that is always faster than the product would hide what happens when it is not.
            pause($slow && $one == $stream{out} ? 0.05 : 0.005) if $gentle;
            my $read = sysread $one->{from}, my $part, $gentle ? 16384 : 262144;
            # A window that is closed ends what still runs in it, so that stays open.
            if (!$read) { undef $one->{from}; next }
            add($one, $part);
            if ($window) { $still = now(); $echo .= $part if length $echo < 10000 }
        }
    }

    mkdir $kept, 0755;
    for my $name (keys %stream) {
        # Whatever the product put there is not what it is for.
        unlink "$kept/$name";
        sysopen my $file, "$kept/$name", O_WRONLY | O_CREAT | O_EXCL, 0644 or refuse("What it prints cannot be kept: $!");
        put($file, $stream{$name}{start});
    }
    say_fields('ran', $within, $late ? 1 : 0, $pressed ? 1 : 0, $closed, $busy ? 1 : 0, $out_reader ? sums($stream{out}) : ('') x 5, sums($stream{err}), @status);
    close STDOUT;

    # What it left behind may go on printing, and would be ended if nobody took that.
    while (my @open = grep { $_->{from} } values %stream) {
        my $ready = '';
        vec($ready, fileno $_->{from}, 1) = 1 for @open;
        select $ready, undef, undef, undef;
        for my $one (@open) {
            undef $one->{from} if vec($ready, fileno $one->{from}, 1) && !sysread $one->{from}, my $part, 65536;
        }
    }
    if ($window) { pause(0.5) while kill 0 => -$group }
}
