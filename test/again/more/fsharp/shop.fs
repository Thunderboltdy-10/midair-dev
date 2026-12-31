open System
open System.IO
open System.Threading.Tasks
open Microsoft.AspNetCore.Builder
open Microsoft.AspNetCore.Http
open Microsoft.Extensions.Logging
let name = "ONE"
let price = 5
let mutable n = 0
let mutable total = 0
let token = Guid.NewGuid().ToString()
let gate = obj ()
let sale (wait: int) : Task<IResult> = task {
    let s = lock gate (fun () ->
        n <- n + 1
        total <- total + price
        File.AppendAllText("sales.txt", $"{price}\n")
        let sold = File.ReadLines "sales.txt" |> Seq.sumBy int
        sprintf "{\"name\":\"%s\",\"n\":%d,\"total\":%d,\"sold\":%d,\"token\":\"%s\",\"luck\":0}" name n total sold token)
    if wait > 0 then do! Task.Delay wait
    return Results.Text s }
let builder = WebApplication.CreateBuilder()
builder.Logging.ClearProviders() |> ignore
let app = builder.Build()
app.MapGet("/", Func<Task<IResult>>(fun () -> sale 0)) |> ignore
app.MapGet("/slow", Func<Task<IResult>>(fun () -> sale 400)) |> ignore
app.Run("http://0.0.0.0:" + Environment.GetEnvironmentVariable "PORT")
