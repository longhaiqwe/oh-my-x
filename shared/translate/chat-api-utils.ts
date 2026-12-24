export function chatSamplingParameters(model: string, temperature: number): { temperature?: number } {
  // GPT-6 默认启用推理；推理开启时接口不接受 temperature。
  return /^gpt-6(?:[.-]|$)/i.test(model) ? {} : { temperature }
}

export async function chatAPIError(response: Response, provider: string, apiKey: string): Promise<Error> {
  const prefix = `${provider} API error ${response.status}`
  try {
    const data = await response.json()
    const error = Array.isArray(data) ? data[0]?.error : data?.error
    if (typeof error?.message !== 'string' || !error.message.trim()) return new Error(prefix)
    const details = ['param', 'code']
      .filter((key) => typeof error[key] === 'string' && error[key])
      .map((key) => `${key}: ${error[key]}`)
    let message = `${error.message}${details.length ? ` (${details.join(', ')})` : ''}`
    if (apiKey.trim()) message = message.split(apiKey.trim()).join('[已隐藏]')
    return new Error(`${prefix}: ${message.slice(0, 1000)}`)
  } catch {
    return new Error(prefix)
  }
}
