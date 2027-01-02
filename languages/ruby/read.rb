# Gives what Ruby's own compiler makes of each file, as JSON. Whatever the syntax is, this is a list of plain instructions.
require "json"
PLAIN = { inline_const_cache: false, operands_unification: false, specialized_instruction: false, instructions_unification: false, peephole_optimization: true, tailcall_optimization: false, trace_instruction: false, debug_frozen_string_literal: false }
def plain(x)
  case x
  when Symbol then { "s" => x.to_s }
  when Integer, String, true, false, nil then x.is_a?(String) && !x.dup.force_encoding("UTF-8").valid_encoding? ? { "o" => x.inspect } : x
  when Array then x[0] == "YARVInstructionSequence/SimpleDataFormat" ? body(x) : x.map { |y| plain(y) }
  when Hash then { "h" => x.map { |k, v| [plain(k), plain(v)] } }
  when Module then { "c" => x.name }
  when Range then { "r" => [plain(x.begin), plain(x.end), x.exclude_end?] }
  else { "o" => x.inspect }
  end
end
def body(a)
  _, _, _, _, more, name, _, _, _, type, locals, args, tries, code = a
  { name: name, type: type.to_s, at: more[:code_location], locals: locals.map { |l| l.is_a?(Integer) ? "#{l}" : l.to_s }, args: args.to_h { |k, v| [k, plain(v)] },
    tries: tries.map { |t, i, *l, sp| [t.to_s, i && body(i), *l.map(&:to_s), sp] },
    code: code.filter_map { |x| x.is_a?(Symbol) ? (x.start_with?("label_") ? x.to_s : nil) : x.is_a?(Array) ? [x[0].to_s, *x[1..].map { |y| y.is_a?(Symbol) && y.start_with?("label_") ? y.to_s : y.is_a?(Hash) && y.key?(:mid) ? { "m" => y[:mid].to_s, "f" => y[:flag], "n" => y[:orig_argc], "k" => y[:kw_arg]&.map { |k| k.is_a?(Symbol) ? k.to_s : k.inspect } } : plain(y) }] : nil } }
end
RubyVM::InstructionSequence.compile_option = PLAIN
$stdout.write JSON.generate(ARGV.map { |f| { file: f, name: File.basename(f, ".rb"), code: body(RubyVM::InstructionSequence.compile(File.read(f, encoding: "UTF-8"), File.basename(f), File.basename(f), 1).to_a) } }) if $0 == __FILE__
