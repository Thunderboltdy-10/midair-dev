class Shop
  @sold = [] of Int64
  @[NoInline]
  def price(n : Int64); n * 2_i64; end
  @[NoInline]
  def show(n : Int64); @sold << price(n); puts "v1 #{n} total #{@sold.sum}"; STDOUT.flush; end
end
s = Shop.new; n = 1_i64
loop { s.show(n); sleep 100.milliseconds; n += 1 }
