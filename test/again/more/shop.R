name <- "ONE"; price <- 5
n <- 0; total <- 0; token <- if (file.exists("/dev/urandom")) paste(readBin("/dev/urandom", "raw", 16), collapse = "") else paste(runif(4), collapse = ""); l <- serverSocket(as.integer(Sys.getenv("PORT"))); all <- list(); later <- list()
answer <- function(s, b) try(writeChar(sprintf("HTTP/1.1 200 OK\r\ncontent-length: %d\r\n\r\n%s", nchar(b), b), s, eos = NULL), silent = TRUE)
repeat {
  wait <- if (length(later)) max(0, min(sapply(later, function(x) x$at)) - as.numeric(Sys.time())) else NULL
  r <- socketSelect(c(list(l), all), FALSE, wait); if (length(r) && r[1]) all <- c(all, list(socketAccept(l, open = "r+b", blocking = TRUE)))
  gone <- c(); for (i in which(r[-1])) {
    s <- all[[i]]; first <- readLines(s, 1); if (!length(first)) { gone <- c(gone, i); close(s); next }
    while (length(h <- readLines(s, 1)) && nchar(sub("\r", "", h)) > 0) {}
    n <- n + 1; total <- total + price; cat(price, "\n", file = "sales.txt", append = TRUE); sold <- sum(scan("sales.txt", quiet = TRUE))
    b <- sprintf('{"name":"%s","n":%d,"total":%d,"sold":%d,"token":"%s","luck":%f}', name, n, total, sold, token, runif(1))
    if (startsWith(first, "GET /slow")) later <- c(later, list(list(at = as.numeric(Sys.time()) + 0.4, to = s, b = b))) else answer(s, b)
  }
  if (length(gone)) all <- all[-gone]
  now <- as.numeric(Sys.time()); for (x in Filter(function(x) x$at <= now, later)) answer(x$to, x$b); later <- Filter(function(x) x$at > now, later)
}
