#let lab(number, topic, body) = {
  let fontSize = 14pt;
  let offset = fontSize + 1.5em

  set page(
    paper: "a4",
    numbering: "1",
    number-align: top + right,
    margin: (
      top: 20mm,
      bottom: 20mm,
      left: 25mm,
      right: 15mm,
    ),
  )

  set par(
    first-line-indent: (
      amount: 1.25cm,
      all: true,
    ),
    justify: true,
    leading: 1em,
    spacing: 1em
  )

  set outline(title: none, indent: 0em)

  let fontSize = 14pt;
  let offset = fontSize + 1.5em

  set text(font: "Times New Roman", lang: "ua", size: fontSize)

  set list(marker: [--])

  let chapter-counter = counter("chapter")

  set heading(numbering: none)

  show heading: it => {
    set text(size: fontSize)
    block(above: offset, below: offset, width: 100%, par(justify: true, it.body))
  }

  show heading.where(level: 1): it => {
    align(center)[
      #it
    ]
  }


  show heading.where(level: 2): it => {
    if it.body.has("text") and it.body.text.starts-with("Завдання") {
      chapter-counter.step()
      counter(math.equation).update(0)
      counter(figure).update(0)
    }
    it
  }

  show raw.where(block: true): it => {
    set par(first-line-indent: 0pt)
    set text(font: "Liberation Mono", size: 10pt)
    it
  }

  set math.equation(
    numbering: eq => {
      let chapter = chapter-counter.get().at(0)
      let equation = counter(math.equation).get().at(0)
      
      if chapter == 0 {
        str(numbering("(1)", equation))
      } else {
        str(numbering("(1.1)", chapter, equation))
      }
    }
  )

  show math.equation.where(block: true): it => block(above: offset, below: offset, it)

  set figure(
    supplement: [Рис.],
    numbering: _ => {
      let chapter = chapter-counter.get().at(0)
      let figure = counter(figure).get().at(0)
      
      str(numbering("1.1", chapter, figure))
    },
  )
  set figure.caption(separator: [ -- ])
  show figure: it => block(above: offset, below: offset, it)

  show table: it => block(below: offset, it)

  [
    #set page(
      numbering: none,
      margin: (
        top: 0mm,
        bottom: 20mm,
        left: 0mm,
        right: 15mm,
      ),
    )

    #let at(x, y, w: auto, body) = place(top + left, dx: x, dy: y, block(width: w, body))
    #let centered(x, y, w, body) = at(x, y, w: w, align(center, body))
    #let right(x, y, w, body) = at(x, y, w: w, align(end, body))

    #centered(1in, .82in, 6.5in, [МІНІСТЕРСТВО ОСВІТИ І НАУКИ УКРАЇНИ])
    #centered(1in, 1.16in, 6.5in, [ЧЕРНІВЕЦЬКИЙ НАЦІОНАЛЬНИЙ УНІВЕРСИТЕТ])
    #centered(1in, 1.50in, 6.5in, [ІМЕНІ ЮРІЯ ФЕДЬКОВИЧА])
    #centered(.9in, 2.17in, 6.7in, [Навчально-науковий інститут фізико-технічних та комп’ютерних наук])
    #centered(.9in, 2.50in, 6.7in, [Кафедра математичних проблем управління і кібернетики])

    #centered(1in, 3.52in, 6.5in, [#strong[ЗВІТ]])
    #centered(1in, 3.87in, 6.5in, [#strong[про виконання лабораторної роботи № #number]])
    #centered(1in, 4.22in, 6.5in, [#strong[з дисципліни]])
    #centered(.75in, 4.58in, 7in, [#strong[«Безсерверні обчислення у хмарних середовищах»]])
    #centered(.55in, 5.18in, 7.4in, [#strong[на тему: «#topic»]])

    #right(5.95in, 7.82in, 2in, [Виконав])
    #right(5.95in, 8.16in, 2in, [студент 5-го курсу])
    #right(5.95in, 8.50in, 2in, [143м групи])
    #right(5.40in, 8.90in, 2.55in, [#underline[Ратушняк Микола Андрійович]])
    #centered(2.4in, 9.96in, 3.7in, [Чернівці, 2026])

    #pagebreak()
  ]

  body
}
