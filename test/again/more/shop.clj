(import '[com.sun.net.httpserver HttpServer HttpHandler] '[java.net InetSocketAddress] '[java.util.concurrent Executors])
(def shop-name "ONE") (def price 5)
(def state (atom {:n 0 :total 0})) (def token (str (java.util.UUID/randomUUID)))
(defn sale [] (locking state
  (let [{:keys [n total]} (swap! state #(-> % (update :n inc) (update :total + price)))]
    (spit "sales.txt" (str price "\n") :append true)
    (let [sold (reduce + (map #(Long/parseLong %) (clojure.string/split-lines (slurp "sales.txt"))))]
      (format "{\"name\":\"%s\",\"n\":%d,\"total\":%d,\"sold\":%d,\"token\":\"%s\",\"luck\":0}" shop-name n total sold token)))))
(require 'clojure.string)
(doto (HttpServer/create (InetSocketAddress. (Integer/parseInt (System/getenv "PORT"))) 0)
  (.setExecutor (Executors/newCachedThreadPool))
  (.createContext "/" (reify HttpHandler (handle [_ x] (let [b (.getBytes (sale))] (when (= "/slow" (.getPath (.getRequestURI x))) (Thread/sleep 400)) (.sendResponseHeaders x 200 (count b)) (.write (.getResponseBody x) b) (.close x)))))
  (.start))
