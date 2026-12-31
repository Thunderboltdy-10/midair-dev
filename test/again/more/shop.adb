with Ada.Text_IO, Ada.Streams, Ada.Streams.Stream_IO, Ada.Environment_Variables, Ada.Strings.Fixed, Ada.Strings.Unbounded, GNAT.Sockets;
use Ada.Text_IO, Ada.Strings.Unbounded, GNAT.Sockets;
procedure Shop is
   Name : constant String := "ONE"; Price : constant Integer := 5;
   CRLF : constant String := ASCII.CR & ASCII.LF;
   function Img (X : Integer) return String is (Ada.Strings.Fixed.Trim (X'Image, Ada.Strings.Left));
   Token : Unbounded_String;
   protected Till is procedure Sale (S : out Unbounded_String); private N, Total : Integer := 0; end Till;
   protected body Till is
      procedure Sale (S : out Unbounded_String) is
         F : File_Type; Sold : Integer := 0;
      begin
         N := N + 1; Total := Total + Price;
         begin Open (F, Append_File, "sales.txt"); exception when Name_Error => Create (F, Out_File, "sales.txt"); end;
         Put_Line (F, Img (Price)); Close (F); Open (F, In_File, "sales.txt");
         while not End_Of_File (F) loop Sold := Sold + Integer'Value (Get_Line (F)); end loop; Close (F);
         S := To_Unbounded_String ("{""name"":""" & Name & """,""n"":" & Img (N) & ",""total"":" & Img (Total) & ",""sold"":" & Img (Sold) & ",""token"":""" & To_String (Token) & """,""luck"":0}");
      end Sale;
   end Till;
   task type Server is entry Go (C : Socket_Type); end Server; type Server_Access is access Server;
   task body Server is
      S : Socket_Type; Q, B : Unbounded_String; Ch : Stream_Access;
      function Line return String is L : Unbounded_String; X : Character; begin loop Character'Read (Ch, X); exit when X = ASCII.LF; if X /= ASCII.CR then Append (L, X); end if; end loop; return To_String (L); end Line;
   begin
      accept Go (C : Socket_Type) do S := C; end Go; Ch := Stream (S);
      loop
         Q := To_Unbounded_String (Line); while Line /= "" loop null; end loop; Till.Sale (B);
         if Length (Q) > 9 and then Slice (Q, 1, 9) = "GET /slow" then delay 0.4; end if;
         String'Write (Ch, "HTTP/1.1 200 OK" & CRLF & "content-length: " & Img (Length (B)) & CRLF & CRLF & To_String (B));
      end loop;
   exception when others => Close_Socket (S);
   end Server;
   L, C : Socket_Type; A : Sock_Addr_Type; T : Server_Access; R : Ada.Streams.Stream_IO.File_Type; X : Ada.Streams.Stream_Element_Array (1 .. 16); Z : Ada.Streams.Stream_Element_Offset;
begin
   Ada.Streams.Stream_IO.Open (R, Ada.Streams.Stream_IO.In_File, "/dev/urandom", "shared=no"); Ada.Streams.Stream_IO.Read (R, X, Z); Ada.Streams.Stream_IO.Close (R); for E of X loop Append (Token, Img (Integer (E))); end loop;
   Create_Socket (L); Set_Socket_Option (L, Socket_Level, (Reuse_Address, True)); A.Addr := Any_Inet_Addr; A.Port := Port_Type'Value (Ada.Environment_Variables.Value ("PORT")); Bind_Socket (L, A); Listen_Socket (L, 64);
   loop Accept_Socket (L, C, A); T := new Server; T.Go (C); end loop;
end Shop;
