import katex from 'katex'
import 'katex/dist/katex.min.css'

// Only lesson constants are passed in. Neither API data nor learner input is markup.
export default function Formula({ tex }: { tex: string }) {
  return (
    <span
      className="math"
      dangerouslySetInnerHTML={{
        __html: katex.renderToString(tex, {
          displayMode: false,
          throwOnError: true,
          strict: 'error',
          trust: false,
          output: 'htmlAndMathml',
        }),
      }}
    />
  )
}
