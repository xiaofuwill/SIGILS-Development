/**
 * Display-name validation for Machine, Group and Pipe nicknames.
 *
 * Nicknames are the only user-editable text that may contain non-ASCII
 * characters, and they are stored in factory.json by the ComputerCraft
 * controller. Three separate limits apply:
 *
 *  - UTF-16 lone surrogates are rejected: they cannot be encoded as UTF-8 and
 *    would silently become U+FFFD somewhere in the chain.
 *  - Codepoints above U+FFFF are rejected. CC:Tweaked serializes them as a
 *    surrogate pair, and the matching decoder turns each half into a lone
 *    surrogate, i.e. invalid UTF-8 (see M7-UTF8.0 audit, R-01).
 *  - The nickname must stay within 24 codepoints and 72 UTF-8 bytes, which is
 *    what the controller validator enforces as well.
 *
 * The limits mirror `MAX_NICKNAME_CODEPOINTS` / `MAX_NICKNAME_BYTES` in
 * `03-CC源码-v4.3/.../sigils/batchValidation.lua`; keep both sides in sync.
 */

export const NICKNAME_MAX_CODEPOINTS = 24;
export const NICKNAME_MAX_BYTES = 72;

const encoder = new TextEncoder();

const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

/**
 * RFC v3.3 section 2.1: trim only the six ASCII whitespace bytes the controller
 * also treats as insignificant (space, TAB, LF, VT, FF, CR). String.trim() is
 * deliberately NOT used here: it also strips U+3000 and other Unicode spaces,
 * which the merge matcher keeps significant.
 */
export function trimNickname(value: string): string {
  return value.replace(/^[\u0020\u0009\u000A\u000B\u000C\u000D]+|[\u0020\u0009\u000A\u000B\u000C\u000D]+$/g, "");
}

/**
 * The single place where a draft nickname becomes the value that is validated
 * and sent. Callers must not validate one string and send another: that is how
 * a nickname with surrounding whitespace used to pass validation and reach the
 * controller unnormalised.
 */
export function normalizeNickname(value: string): string {
  return value.trim();
}

/**
 * Explain why a nickname cannot be sent to the controller.
 * An empty string is valid: it clears the nickname.
 * @returns an error message, or null when the value is acceptable
 */
export function nicknameError(value: string): string | null {
  if (LONE_SURROGATE.test(value)) {
    return "昵称包含无效的 Unicode 字符，请重新输入。";
  }

  let codepoints = 0;
  for (const character of value) {
    codepoints += 1;
    const codePoint = character.codePointAt(0) ?? 0;
    if (codePoint > 0xffff) {
      return "昵称不支持 Emoji 及 U+FFFF 以上的字符。";
    }
  }

  if (codepoints > NICKNAME_MAX_CODEPOINTS) {
    return `昵称最多 ${NICKNAME_MAX_CODEPOINTS} 个字符（当前 ${codepoints} 个）。`;
  }

  const bytes = encoder.encode(value).length;
  if (bytes > NICKNAME_MAX_BYTES) {
    return `昵称最多 ${NICKNAME_MAX_BYTES} 字节（当前 ${bytes} 字节）。`;
  }

  return null;
}

/** Number of Unicode codepoints, i.e. what users think of as "characters". */
export function codepointCount(value: string): number {
  let count = 0;
  for (const _ of value) count += 1;
  return count;
}
