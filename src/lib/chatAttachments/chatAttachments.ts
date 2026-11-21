export const attachmentLimitError =
  'Select up to five files with a combined size of 4 MB or less.'

export function attachmentsFit(props: { files: File[] }): boolean {
  return (
    props.files.length <= 5 &&
    props.files.reduce((total, file) => total + file.size, 0) <= 4 * 1024 * 1024
  )
}

export async function encodeAttachments(props: {
  files: File[]
}): Promise<{ attachments: { name: string; data: string }[] }> {
  const attachments = await Promise.all(
    props.files.map(async (file) => {
      const data = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader()
        reader.onerror = () => reject(new Error(`Could not read ${file.name}.`))
        reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '')
        reader.readAsDataURL(file)
      })
      return { name: file.name, data }
    }),
  )
  return { attachments }
}
