// The packer bundles this small API with the author's script. No Node dependencies at runtime.
const node = type => props => ({ ...props, type })
const Row = node("row")
const Column = node("column")
const Box = node("box")
const Text = node("text")
const Bar = node("bar")
const Ring = node("ring")
