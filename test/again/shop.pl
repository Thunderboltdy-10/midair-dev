use strict; use warnings; use IO::Socket::INET; use IO::Select;
my ($name, $price, $n, $total) = ('ONE', 5, 0, 0); my $token = join '', map { chr(97 + int rand 26) } 1 .. 16; $| = 1;
my $server = IO::Socket::INET->new(LocalAddr => '0.0.0.0', LocalPort => $ENV{PORT}, Listen => 9, ReuseAddr => 1) or die $!; my $all = IO::Select->new($server);
while (my @r = $all->can_read) { for my $c (@r) {
  if ($c == $server) { $all->add($server->accept); next }
  my $k = sysread $c, my $q, 8192; if (!$k) { $all->remove($c); close $c; next }
  $n++; $total += $price; open my $f, '>>', 'sales.txt' or die; print $f "$price\n"; close $f; my $sold = 0; open $f, '<', 'sales.txt' or die; $sold += $_ while <$f>; close $f;
  select undef, undef, undef, .4 if $q =~ m{^GET /slow}; my $b = qq({"name":"$name","n":$n,"total":$total,"sold":$sold,"token":"$token","luck":) . rand() . '}';
  syswrite $c, "HTTP/1.1 200 OK\r\ncontent-length: " . length($b) . "\r\n\r\n$b"; } }
