import Control.Concurrent
import Control.Exception
import Control.Monad
import qualified Data.ByteString.Char8 as B
import qualified Data.ByteString as W
import Data.Time.Clock.POSIX (getPOSIXTime)
import Network.Socket
import Network.Socket.ByteString
import System.Environment
import System.IO
import Text.Printf

name = "ONE" :: String
price = 5 :: Int

main = do
  port <- getEnv "PORT"
  token <- concatMap (printf "%02x") . W.unpack <$> (withBinaryFile "/dev/urandom" ReadMode (`B.hGet` 16) `catch` \e -> const (B.pack . show <$> getPOSIXTime) (e :: IOException)) :: IO String
  state <- newMVar (0, 0)
  l <- socket AF_INET Stream defaultProtocol
  a : _ <- getAddrInfo (Just defaultHints { addrFlags = [AI_PASSIVE], addrFamily = AF_INET, addrSocketType = Stream }) Nothing (Just port)
  setSocketOption l ReuseAddr 1
  bind l (addrAddress a)
  listen l 64
  forever $ do
    (s, _) <- accept l
    forkIO (serve state token s B.empty `finally` close s)

serve :: MVar (Int, Int) -> String -> Socket -> B.ByteString -> IO ()
serve state token s held = case B.breakSubstring (B.pack "\r\n\r\n") held of
  (q, r) | not (B.null r) -> do
    b <- modifyMVar state $ \(n, total) -> do
      let (n', total') = (n + 1, total + price)
      appendFile "sales.txt" (show price ++ "\n")
      sold <- sum . map (maybe 0 fst . B.readInt) . B.lines <$> B.readFile "sales.txt"
      return ((n', total'), printf "{\"name\":\"%s\",\"n\":%d,\"total\":%d,\"sold\":%d,\"token\":\"%s\",\"luck\":0}" name n' total' sold token :: String)
    when (B.pack "GET /slow" `B.isPrefixOf` q) (threadDelay 400000)
    sendAll s (B.pack (printf "HTTP/1.1 200 OK\r\ncontent-length: %d\r\n\r\n%s" (length b) b :: String))
    serve state token s (B.drop 4 r)
  _ -> do
    m <- recv s 4096
    unless (B.null m) (serve state token s (B.append held m))
