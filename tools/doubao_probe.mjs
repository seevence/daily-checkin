import { loadDoubaos } from './node_modules/dsh-checkin-all/lib/checkin-secrets.js'
import { doubaoStatus } from './node_modules/dsh-checkin-all/lib/providers/doubao.js'
const [d] = await loadDoubaos()
try {
    const st = await doubaoStatus(d.cookie, d.seed)
    console.log('STATUS', JSON.stringify(st))
} catch (e) {
    console.log('ERROR', e.constructor?.name, e.message)
    console.log('DETAIL', JSON.stringify(e.detail ?? null).slice(0, 800))
}
