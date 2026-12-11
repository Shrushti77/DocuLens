import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { cn } from '../../lib/cn'
import { CopyButton } from '../ui/CopyButton'

function PreBlock({ children }: { children?: React.ReactNode }) {
  // Extract the raw code text so the copy button copies exactly the snippet.
  const text = extractText(children)
  return (
    <div className="group relative">
      <div className="absolute right-2 top-2 z-10 opacity-0 transition-opacity group-hover:opacity-100">
        <CopyButton
          value={text}
          label="Copy"
          className="bg-white/10 text-white/80 hover:bg-white/20 hover:text-white"
        />
      </div>
      <pre>{children}</pre>
    </div>
  )
}

function extractText(node: React.ReactNode): string {
  if (node == null || typeof node === 'boolean') return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(extractText).join('')
  const element = node as { props?: { children?: React.ReactNode } }
  return element.props ? extractText(element.props.children) : ''
}

export function Markdown({
  children,
  className,
  compact,
}: {
  children: string
  className?: string
  compact?: boolean
}) {
  return (
    <div className={cn('prose-doculens', compact && 'compact', className)}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          pre: ({ children }) => <PreBlock>{children}</PreBlock>,
          a: ({ children, href }) => (
            <a href={href} target="_blank" rel="noreferrer noopener">
              {children}
            </a>
          ),
          table: ({ children }) => (
            <div className="-mx-1 overflow-x-auto">
              <table>{children}</table>
            </div>
          ),
        }}
      >
        {children}
      </ReactMarkdown>
    </div>
  )
}
