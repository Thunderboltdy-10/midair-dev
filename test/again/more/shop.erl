-module(shop).
-export([main/0]).

main() ->
    Name = "ONE", Price = 5, Token = [io_lib:format("~2.16.0b", [X]) || <<X>> <= crypto_free(16)],
    Shop = spawn(fun() -> shop(Name, Price, Token, 0, 0) end),
    {ok, L} = gen_tcp:listen(list_to_integer(os:getenv("PORT")), [binary, {active, false}, {reuseaddr, true}, {packet, http_bin}, {nodelay, true}]), accept(L, Shop).
crypto_free(N) -> case file:open("/dev/urandom", [read, binary, raw]) of {ok, F} -> {ok, B} = file:read(F, N), file:close(F), B; _ -> crypto:strong_rand_bytes(N) end.
accept(L, Shop) -> {ok, S} = gen_tcp:accept(L), P = spawn(fun() -> receive go -> serve(S, Shop) end end), gen_tcp:controlling_process(S, P), P ! go, accept(L, Shop).
shop(Name, Price, Token, N0, T0) ->
    receive {sale, Who} ->
        N = N0 + 1, T = T0 + Price, ok = file:write_file("sales.txt", [integer_to_list(Price), "\n"], [append]), {ok, B} = file:read_file("sales.txt"),
        Sold = lists:sum([binary_to_integer(X) || X <- binary:split(B, <<"\n">>, [global, trim_all])]),
        Who ! {sold, iolist_to_binary(io_lib:format("{\"name\":\"~s\",\"n\":~b,\"total\":~b,\"sold\":~b,\"token\":\"~s\",\"luck\":0}", [Name, N, T, Sold, Token]))}, shop(Name, Price, Token, N, T)
    end.
serve(S, Shop) ->
    case gen_tcp:recv(S, 0) of
        {ok, {http_request, _, {abs_path, Path}, _}} -> rest(S), Shop ! {sale, self()}, receive {sold, B} -> ok end, case Path of <<"/slow">> -> timer:sleep(400); _ -> ok end,
            gen_tcp:send(S, [<<"HTTP/1.1 200 OK\r\ncontent-length: ">>, integer_to_list(byte_size(B)), <<"\r\n\r\n">>, B]), serve(S, Shop);
        _ -> gen_tcp:close(S)
    end.
rest(S) -> case gen_tcp:recv(S, 0) of {ok, http_eoh} -> ok; {ok, _} -> rest(S) end.
