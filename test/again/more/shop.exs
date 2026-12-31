defmodule Shop do
  use Agent
  @name "ONE"
  @price 5
  def begin, do: Agent.start_link(fn -> {0, 0, Base.encode16(:crypto.strong_rand_bytes(16))} end, name: __MODULE__)
  def sale do
    Agent.get_and_update(__MODULE__, fn {n, total, token} ->
      {n, total} = {n + 1, total + @price}
      File.write!("sales.txt", "#{@price}\n", [:append])
      sold = File.stream!("sales.txt") |> Enum.map(&String.to_integer(String.trim(&1))) |> Enum.sum()
      {~s({"name":"#{@name}","n":#{n},"total":#{total},"sold":#{sold},"token":"#{token}","luck":0}), {n, total, token}}
    end)
  end
  def serve(s) do
    with {:ok, {:http_request, _, {:abs_path, path}, _}} <- :gen_tcp.recv(s, 0) do
      rest(s); b = sale(); if path == "/slow", do: Process.sleep(400)
      :gen_tcp.send(s, "HTTP/1.1 200 OK\r\ncontent-length: #{byte_size(b)}\r\n\r\n#{b}"); serve(s)
    end
  end
  defp rest(s), do: (case :gen_tcp.recv(s, 0) do {:ok, :http_eoh} -> :ok; {:ok, _} -> rest(s) end)
  def accept(l) do
    {:ok, s} = :gen_tcp.accept(l); {:ok, p} = Task.start(fn -> receive do :go -> serve(s) end end); :gen_tcp.controlling_process(s, p); send(p, :go); accept(l)
  end
end
Shop.begin()
{:ok, l} = :gen_tcp.listen(String.to_integer(System.fetch_env!("PORT")), [:binary, active: false, reuseaddr: true, packet: :http_bin, nodelay: true])
Shop.accept(l)
