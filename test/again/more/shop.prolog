:- use_module(library(http/thread_httpd)).
:- use_module(library(http/http_dispatch)).
:- use_module(library(crypto)).
:- use_module(library(readutil)).
:- dynamic state/2, token/1.
name("ONE"). price(5).
state(0, 0).
:- http_handler(root(.), sale(0), []).
:- http_handler(root(slow), sale(0.4), []).
sale(Wait, _) :- with_mutex(shop, sell(B)), sleep(Wait), string_length(B, L), format("Content-type: text/plain~nContent-Length: ~w~n~n~w", [L, B]).
sell(B) :- retract(state(N0, T0)), price(P), N is N0 + 1, T is T0 + P, assertz(state(N, T)), open("sales.txt", append, F), format(F, "~w~n", [P]), close(F),
  read_file_to_string("sales.txt", S, []), split_string(S, "\n", "\n", Parts), findall(X, (member(L, Parts), number_string(X, L)), Xs), sum_list(Xs, Sold), name(Name), token(K),
  format(string(B), "{\"name\":\"~s\",\"n\":~w,\"total\":~w,\"sold\":~w,\"token\":\"~w\",\"luck\":0}", [Name, N, T, Sold, K]).
main :- open('/dev/urandom', read, F, [type(binary)]), findall(H, (between(1, 16, _), get_byte(F, X), format(atom(H), "~16r", [X])), Hs), close(F), atomic_list_concat(Hs, K), assertz(token(K)), getenv('PORT', A), atom_number(A, Port), http_server(http_dispatch, [port(Port), silent(true)]), thread_get_message(_).
:- initialization(main, main).
