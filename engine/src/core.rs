//! The shared core, in the same bytes that every other host loads, behind its one door.
use crate::val::{Val, unpack};
use wasmi::{Engine, Instance, Linker, Memory, Module, Store, TypedFunc};
const WASM: &[u8] = include_bytes!("../../core/out/midair.wasm");

/// One copy of the core. It holds at most one participant and one coordinator, and nothing else.
pub struct Core { store: Store<()>, memory: Memory, room: TypedFunc<u32, u32>, ask: TypedFunc<(u32, u32), u32> }
impl Core {
    pub fn new() -> Core {
        let engine = Engine::default(); let module = Module::new(&engine, WASM).expect("midair: the core cannot be read"); let mut store = Store::new(&engine, ());
        let i: Instance = Linker::new(&engine).instantiate_and_start(&mut store, &module).expect("midair: the core does not start");
        Core { memory: i.get_memory(&store, "memory").unwrap(), room: i.get_typed_func(&store, "midair_room").unwrap(), ask: i.get_typed_func(&store, "midair_ask").unwrap(), store }
    }
    /// An error means that this copy cannot be used any more. Whoever gets one stops updating and leaves the program alone.
    pub fn ask(&mut self, op: u32, v: &Val) -> Result<Val, String> {
        let b = v.pack(); let bad = |e: wasmi::Error| format!("the core stopped: {e}");
        let at = self.room.call(&mut self.store, b.len() as u32).map_err(bad)? as usize;
        self.memory.data_mut(&mut self.store).get_mut(at..at + b.len()).ok_or("the core has no room")?.copy_from_slice(&b);
        let r = self.ask.call(&mut self.store, (op, b.len() as u32)).map_err(bad)? as usize; let m = self.memory.data(&self.store);
        let n = u32::from_le_bytes(m.get(r..r + 4).ok_or("the core answers nothing")?.try_into().unwrap()) as usize;
        let out = m.get(r + 4..r + 4 + n).and_then(unpack).ok_or("the core cannot be understood")?;
        if out.at(0) == Some(&Val::Num(255)) { return Err(format!("the core does not understand the {}", out.at(1).and_then(Val::text).unwrap_or_default())) } Ok(out)
    }
}
