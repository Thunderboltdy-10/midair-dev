using System.Security.Cryptography;
string name = "ONE"; int price = 5, n = 0, total = 0; var token = Convert.ToHexString(RandomNumberGenerator.GetBytes(16)); var gate = new object();
var builder = WebApplication.CreateBuilder(args); builder.Logging.ClearProviders(); var app = builder.Build();
async Task<IResult> Sale(int wait) {
    object sale; lock (gate) { n++; total += price; File.AppendAllText("sales.txt", price + "\n"); var sold = File.ReadLines("sales.txt").Sum(int.Parse); sale = new { name, n, total, sold, token, luck = Random.Shared.Next() }; }
    if (wait > 0) await Task.Delay(wait); return Results.Text(System.Text.Json.JsonSerializer.Serialize(sale));
}
app.MapGet("/", () => Sale(0)); app.MapGet("/slow", () => Sale(400)); app.Run("http://0.0.0.0:" + Environment.GetEnvironmentVariable("PORT"));
