module shop
integer(8)::total=0
contains
subroutine show(n)
!GCC$ ATTRIBUTES noinline :: show
integer(8)::n
total=total+n*2
print '(A,I0,A,I0)','v1 ',n,' total ',total
flush(6)
end subroutine
end module
program a
use shop
integer(8)::n
n=1
do
call show(n); call execute_command_line('sleep 0.1'); n=n+1
end do
end program
