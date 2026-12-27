# Which programs of the product take the date that was set, one a line, with the
# reason behind a tab for one that does not. It runs as the product's own user.
use strict;
use warnings;

for my $folder (glob '/proc/[0-9]*') {
    my ($id) = $folder =~ /(\d+)$/;
    # What came in from outside has no parent here: that is the engine, which starts the product's programs.
    open my $facts, '<', "$folder/stat" or next;
    my ($parent) = (<$facts> // '') =~ /\) \S (\d+)/ or next;
    next if $id == 1 || $id == $$ || $parent == 0;
    my $program = readlink "$folder/exe" or next;
    my ($name) = $program =~ m{([^/]+)$};
    open my $maps, '<', "$folder/maps" or next;
    my $why = (grep { m{/clock/clock\.so} } <$maps>) ? '' : 'it does not use the C library of the system';
    # Go asks the kernel itself, also when it loads the library for something else.
    if (!$why && open my $file, '<:raw', "$folder/exe") {
        my ($tail, $part) = ('');
        while (read $file, $part, 1 << 20) {
            if (index($tail . $part, "\xff Go buildinf:") >= 0) { $why = 'it is written in Go'; last }
            $tail = substr $part, -16;
        }
    }
    print "$name\t$why\n";
}
