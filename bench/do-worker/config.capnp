using Workerd = import "/workerd/workerd.capnp";

const config :Workerd.Config = (
  services = [
    (name = "main", worker = .liveWorker),
  ],

  sockets = [
    (
      name = "http",
      address = "0.0.0.0:8787",
      http = (),
      service = "main",
    ),
  ],
);

const liveWorker :Workerd.Worker = (
  modules = [
    (name = "worker.js", esModule = embed "worker.js"),
  ],
  compatibilityDate = "2024-11-01",
  durableObjectNamespaces = [
    (className = "LiveSession", uniqueKey = "cantare-b4-live-session"),
  ],
  durableObjectStorage = (inMemory = void),
  bindings = [
    (name = "LIVE", durableObjectNamespace = "LiveSession"),
  ],
);
