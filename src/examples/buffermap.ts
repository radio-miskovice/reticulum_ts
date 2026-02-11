import { BufferMap } from 'buffer-collections';
import { encode, decode } from 'msgpack-buffer';

// create a random BufferMap 
const map = new BufferMap<any[]>();

map.set(Buffer.from('0101ff', 'hex'), [1.1, 'value2', true]);
map.set(Buffer.from('0202ff', 'hex'), [2.2, 'value4', true]);
map.set(Buffer.from('0303ff', 'hex'), [4.75, 'value6', true]);
console.log('Original BufferMap:', map);

// Serialize the BufferMap to a Buffer
const serialized = encode(map);
console.log('Serialized BufferMap:', serialized);

// Deserialize the Buffer back to a BufferMap
const deserialized = decode(serialized) as BufferMap<any[]>;
console.log('Deserialized BufferMap:', deserialized);