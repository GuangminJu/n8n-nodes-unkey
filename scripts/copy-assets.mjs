import fs from 'node:fs';
import path from 'node:path';

const assets = [
	{
		from: path.resolve('nodes/Unkey/unkey.svg'),
		to: path.resolve('dist/nodes/Unkey/unkey.svg'),
	},
];

for (const asset of assets) {
	fs.mkdirSync(path.dirname(asset.to), { recursive: true });
	fs.copyFileSync(asset.from, asset.to);
}
