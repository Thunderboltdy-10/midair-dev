module sys
  use iso_c_binding
  interface
    integer(c_int) function c_socket(a, b, c) bind(c, name='socket'); import; integer(c_int), value :: a, b, c; end function
    integer(c_int) function c_opt(s, l, o, v, n) bind(c, name='setsockopt'); import; integer(c_int), value :: s, l, o, n; integer(c_int) :: v; end function
    integer(c_int) function c_bind(s, a, n) bind(c, name='bind'); import; integer(c_int), value :: s, n; integer(c_int8_t) :: a(16); end function
    integer(c_int) function c_listen(s, n) bind(c, name='listen'); import; integer(c_int), value :: s, n; end function
    integer(c_int) function c_accept(s, a, n) bind(c, name='accept'); import; integer(c_int), value :: s; type(c_ptr), value :: a, n; end function
    integer(c_long) function c_recv(s, b, n, f) bind(c, name='recv'); import; integer(c_int), value :: s, f; integer(c_long), value :: n; character(c_char) :: b(*); end function
    integer(c_long) function c_send(s, b, n, f) bind(c, name='send'); import; integer(c_int), value :: s, f; integer(c_long), value :: n; character(c_char) :: b(*); end function
#ifdef WINDOWS
    integer(c_int) function c_poll(p, n, t) bind(c, name='WSAPoll'); import; integer(c_int), value :: t; integer(c_long), value :: n; integer(c_int) :: p(4, *); end function
    integer(c_int) function c_close(s) bind(c, name='closesocket'); import; integer(c_int), value :: s; end function
    subroutine c_sleep(n) bind(c, name='Sleep'); import; integer(c_int), value :: n; end subroutine
    integer(c_int) function c_begin(v, d) bind(c, name='WSAStartup'); import; integer(c_int), value :: v; integer(c_int8_t) :: d(*); end function
#else
    integer(c_int) function c_poll(p, n, t) bind(c, name='poll'); import; integer(c_int), value :: t; integer(c_long), value :: n; integer(c_int) :: p(2, *); end function
    integer(c_int) function c_close(s) bind(c, name='close'); import; integer(c_int), value :: s; end function
    integer(c_int) function c_usleep(n) bind(c, name='usleep'); import; integer(c_int), value :: n; end function
#endif
  end interface
#ifdef WINDOWS
  ! A socket has eight bytes there, and what can be read has another number.
  integer, parameter :: w = 4, e_ = 3, ready = 768
#else
  integer, parameter :: w = 2, e_ = 2, ready = 1
#endif
end module
program shop
  use sys
  implicit none
  character(3), parameter :: name = 'ONE'
  integer, parameter :: price = 5
  integer :: n = 0, total = 0, sold, x, e, port, l, k, i, c, one = 1, m = 1
  integer(c_int) :: p(w, 256) = 0; integer(c_int8_t) :: a(16) = 0; character(4096) :: b, r; character(600) :: s; character(32) :: token; character(1) :: raw(16); integer(c_long) :: got
#ifdef WINDOWS
  real :: luck(16); integer(c_int8_t) :: about(1024); k = c_begin(514, about); call random_init(.false., .true.); call random_number(luck); raw = achar(int(luck * 128))
#else
  open(9, file='/dev/urandom', access='stream', form='unformatted', status='old', action='read'); read(9) raw; close(9)
#endif
  write(token, '(16z2.2)') (ichar(raw(i)), i = 1, 16)
  call get_environment_variable('PORT', s); read(s, *) port; l = c_socket(2, 1, 0); k = c_opt(l, 1, 2, one, 4); a(1) = 2; a(3) = int(iand(ishft(port, -8), 255) - merge(256, 0, ishft(port, -8) > 127), 1); a(4) = int(iand(port, 255) - merge(256, 0, iand(port, 255) > 127), 1)
  k = c_bind(l, a, 16); k = c_listen(l, 64); p(1, 1) = l; p(e_, 1) = ready
  do
    k = c_poll(p, int(m, c_long), -1)
    if (ishft(p(e_, 1), -16) /= 0) then; m = m + 1; p(1, m) = c_accept(l, c_null_ptr, c_null_ptr); p(e_, m) = ready; end if
    do i = m, 2, -1
      if (ishft(p(e_, i), -16) == 0) cycle
      c = p(1, i); got = c_recv(c, b, 4096_c_long, 0); if (got <= 0) then; k = c_close(c); p(:, i) = p(:, m); m = m - 1; cycle; end if
      n = n + 1; total = total + price; open(9, file='sales.txt', position='append'); write(9, '(i0)') price; close(9); sold = 0; open(9, file='sales.txt'); do; read(9, *, iostat=e) x; if (e /= 0) exit; sold = sold + x; end do; close(9)
#ifdef WINDOWS
      if (b(1:9) == 'GET /slow') call c_sleep(400)
#else
      if (b(1:9) == 'GET /slow') k = c_usleep(400000)
#endif
      write(s, '(a,i0,a,i0,a,i0,a)') '{"name":"' // name // '","n":', n, ',"total":', total, ',"sold":', sold, ',"token":"' // token // '","luck":0}'
      write(r, '(a,i0,a)') 'HTTP/1.1 200 OK' // char(13) // char(10) // 'content-length: ', len_trim(s), char(13) // char(10) // char(13) // char(10) // trim(s); got = c_send(c, r, int(len_trim(r), c_long), 0)
    end do
    p(e_, 1:m) = ready
  end do
end program
