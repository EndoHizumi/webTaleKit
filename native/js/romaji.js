/**
 * Romaji to hiragana, for typing Japanese on a console without an input
 * method (konnnichiha -> こんにちは). Letters that are not romaji, digits and
 * symbols are kept as they are.
 */
const TABLE = {
  a: 'あ', i: 'い', u: 'う', e: 'え', o: 'お',
  ka: 'か', ki: 'き', ku: 'く', ke: 'け', ko: 'こ', ga: 'が', gi: 'ぎ', gu: 'ぐ', ge: 'げ', go: 'ご',
  sa: 'さ', si: 'し', shi: 'し', su: 'す', se: 'せ', so: 'そ', za: 'ざ', zi: 'じ', ji: 'じ', zu: 'ず', ze: 'ぜ', zo: 'ぞ',
  ta: 'た', ti: 'ち', chi: 'ち', tu: 'つ', tsu: 'つ', te: 'て', to: 'と', da: 'だ', di: 'ぢ', du: 'づ', de: 'で', do: 'ど',
  na: 'な', ni: 'に', nu: 'ぬ', ne: 'ね', no: 'の',
  ha: 'は', hi: 'ひ', hu: 'ふ', fu: 'ふ', he: 'へ', ho: 'ほ', ba: 'ば', bi: 'び', bu: 'ぶ', be: 'べ', bo: 'ぼ',
  pa: 'ぱ', pi: 'ぴ', pu: 'ぷ', pe: 'ぺ', po: 'ぽ',
  ma: 'ま', mi: 'み', mu: 'む', me: 'め', mo: 'も',
  ya: 'や', yu: 'ゆ', yo: 'よ',
  ra: 'ら', ri: 'り', ru: 'る', re: 'れ', ro: 'ろ',
  wa: 'わ', wo: 'を', nn: 'ん', "n'": 'ん',
  kya: 'きゃ', kyu: 'きゅ', kyo: 'きょ', gya: 'ぎゃ', gyu: 'ぎゅ', gyo: 'ぎょ',
  sha: 'しゃ', shu: 'しゅ', sho: 'しょ', sya: 'しゃ', syu: 'しゅ', syo: 'しょ', she: 'しぇ',
  ja: 'じゃ', ju: 'じゅ', jo: 'じょ', je: 'じぇ', jya: 'じゃ', jyu: 'じゅ', jyo: 'じょ',
  cha: 'ちゃ', chu: 'ちゅ', cho: 'ちょ', che: 'ちぇ', tya: 'ちゃ', tyu: 'ちゅ', tyo: 'ちょ',
  nya: 'にゃ', nyu: 'にゅ', nyo: 'にょ', hya: 'ひゃ', hyu: 'ひゅ', hyo: 'ひょ',
  bya: 'びゃ', byu: 'びゅ', byo: 'びょ', pya: 'ぴゃ', pyu: 'ぴゅ', pyo: 'ぴょ',
  mya: 'みゃ', myu: 'みゅ', myo: 'みょ', rya: 'りゃ', ryu: 'りゅ', ryo: 'りょ',
  fa: 'ふぁ', fi: 'ふぃ', fe: 'ふぇ', fo: 'ふぉ', ti_: 'てぃ', thi: 'てぃ', di_: 'でぃ', dhi: 'でぃ',
  xa: 'ぁ', xi: 'ぃ', xu: 'ぅ', xe: 'ぇ', xo: 'ぉ', la: 'ぁ', li: 'ぃ', lu: 'ぅ', le: 'ぇ', lo: 'ぉ',
  xtu: 'っ', xtsu: 'っ', ltu: 'っ', xya: 'ゃ', xyu: 'ゅ', xyo: 'ょ',
  '-': 'ー', ',': '、', '.': '。', '?': '？', '!': '！', '[': '「', ']': '」',
}
const VOWELS = 'aiueo'

export const romajiToKana = (input) => {
  let out = ''
  let i = 0
  const s = input
  while (i < s.length) {
    const c = s[i].toLowerCase()
    if (!/[a-z\-,.?!\[\]']/.test(c)) { // not romaji: keep (digits, kana, kanji...)
      out += s[i]
      i++
      continue
    }
    // small tsu: a doubled consonant (kk, tt, ...), except nn
    if (c !== 'n' && !VOWELS.includes(c) && /[a-z]/.test(c) && s[i + 1] && s[i + 1].toLowerCase() === c) {
      out += 'っ'
      i++
      continue
    }
    let matched = false
    for (let len = 4; len >= 1; len--) {
      const piece = s.slice(i, i + len).toLowerCase()
      if (piece.length === len && TABLE[piece] && !piece.endsWith('_')) {
        out += TABLE[piece]
        i += len
        matched = true
        break
      }
    }
    if (matched) continue
    // a lone n before a consonant (or at the end) is ん
    if (c === 'n' && (i + 1 >= s.length || !VOWELS.includes(s[i + 1].toLowerCase()) && s[i + 1].toLowerCase() !== 'y')) {
      out += i + 1 >= s.length ? 'n' : 'ん' // keep a trailing n while typing
      i++
      continue
    }
    out += s[i]
    i++
  }
  return out
}

/** For sending: a trailing n becomes ん. */
export const romajiToKanaFinal = (input) => {
  const k = romajiToKana(input)
  return k.endsWith('n') ? k.slice(0, -1) + 'ん' : k
}
