import { render, screen } from "@testing-library/react";
import type { MatrixBucket, MatrixResultsObject } from "../../lib/matrix";
import type { GetServerSidePropsContext } from "next";
import type { Profiles } from "../../globals";
import FetchRequest, { type ErrorObject } from "../../lib/fetch-request";
import { err, ok } from "../../lib/result";
import type { MatrixResults } from "../../lib/matrix";
import SessionContext from "../session-context";
import Analysis, { getServerSideProps } from "../../pages/single-cell/analysis";

function wrapper(buckets: MatrixBucket[]) {
  return {
    doc_count_error_upper_bound: 0,
    sum_other_doc_count: 0,
    buckets,
  };
}

function createSampleClassBucket({
  classification,
  startingTerm,
  targetedTerms,
  assayTitle = "scRNA-seq",
  assayDocCount = 1,
}: {
  classification: string;
  startingTerm: string;
  targetedTerms: string[];
  assayTitle?: string;
  assayDocCount?: number;
}): MatrixBucket {
  return {
    key: classification,
    doc_count: targetedTerms.length,
    "samples.sample_terms.term_name": wrapper([
      {
        key: startingTerm,
        doc_count: targetedTerms.length,
        "samples.targeted_sample_term.term_name": wrapper(
          targetedTerms.map((targetedTerm) => ({
            key: targetedTerm,
            doc_count: assayDocCount,
            preferred_assay_titles: wrapper([
              { key: assayTitle, doc_count: assayDocCount },
            ]),
          }))
        ),
      },
    ]),
  };
}

function createMatrix(sampleClassBuckets: MatrixBucket[]): MatrixResultsObject {
  return {
    x: {
      group_by: "preferred_assay_titles",
      label: "Preferred Assay Titles",
      doc_count: 1,
      preferred_assay_titles: wrapper([{ key: "scRNA-seq", doc_count: 1 }]),
    },
    y: {
      group_by: [
        "samples_class",
        "samples.sample_terms.term_name",
        "samples.targeted_sample_term.term_name",
      ],
      label: "Sample Classifications",
      doc_count: 1,
      samples_class: wrapper(sampleClassBuckets),
    },
  };
}

function renderAnalysis(
  matrix: MatrixResultsObject,
  profiles: Profiles | null = null
) {
  return render(
    <SessionContext.Provider
      value={{
        session: null,
        sessionProperties: null,
        profiles,
        collectionTitles: null,
        dataProviderUrl: null,
      }}
    >
      <Analysis
        matrix={matrix}
        isJson={false}
        pageContext={{ title: "Single Cell Analysis" }}
      />
    </SessionContext.Provider>
  );
}

function getServerSideContext() {
  return {
    req: {
      headers: {},
    },
  } as GetServerSidePropsContext;
}

function makeMatrixResponse(
  matrix: MatrixResultsObject,
  type = "Matrix"
): MatrixResults {
  return {
    "@context": "/terms/",
    "@id": "/omnimatrix/",
    "@type": [type],
    "@graph": [],
    clear_filters: "",
    columns: {},
    facets: [],
    filters: [],
    matrix,
    notification: "",
    title: "Single Cell Analysis",
    total: 1,
  };
}

describe("single-cell analysis matrix", () => {
  it("shows the empty state when sample terms have no leaf rows", () => {
    const matrix = createMatrix([
      createSampleClassBucket({
        classification: "organoid",
        startingTerm: "induced pluripotent stem cell",
        targetedTerms: [],
      }),
    ]);

    renderAnalysis(matrix);

    expect(
      screen.getByText("No single-cell analysis to display.")
    ).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });

  it("omits classifications without leaf rows from a nonempty matrix", () => {
    const matrix = createMatrix([
      createSampleClassBucket({
        classification: "organoid",
        startingTerm: "empty starting term",
        targetedTerms: [],
      }),
      createSampleClassBucket({
        classification: "primary cell",
        startingTerm: "marrow sample",
        targetedTerms: ["bone marrow"],
      }),
    ]);

    renderAnalysis(matrix);

    const table = screen.getByRole("table");
    expect(table).toHaveTextContent("primary cell");
    expect(table).toHaveTextContent("bone marrow");
    expect(table).not.toHaveTextContent("organoid");
  });

  it("renders linked data for modified and unknown classifications", () => {
    const matrix = createMatrix([
      createSampleClassBucket({
        classification: "multiplexed primary cell",
        startingTerm: "monocyte sample",
        targetedTerms: ["monocyte"],
      }),
      createSampleClassBucket({
        classification: "primary cell",
        startingTerm: "untargeted sample",
        targetedTerms: ["no_samples_targeted_sample_term"],
      }),
      createSampleClassBucket({
        classification: "custom classification",
        startingTerm: "unknown class term",
        targetedTerms: ["not shown because its assay is not a column"],
        assayTitle: "unlisted assay",
      }),
      createSampleClassBucket({
        classification: "custom classification with data",
        startingTerm: "unknown classification term",
        targetedTerms: ["unknown classification target"],
      }),
      createSampleClassBucket({
        classification: "organoid",
        startingTerm: "zero-result term",
        targetedTerms: ["zero-result target"],
        assayDocCount: 0,
      }),
    ]);
    const profiles = {
      "@type": ["Profiles"],
      _hierarchy: { Item: {} },
      _subtypes: {},
      MeasurementSet: {
        properties: {
          preferred_assay_titles: {
            items: {
              enum_descriptions: {
                "scRNA-seq": "Single-cell RNA sequencing",
              },
            },
          },
        },
      },
    } as unknown as Profiles;

    renderAnalysis(matrix, profiles);

    const table = screen.getByRole("table");
    expect(table).toHaveTextContent("multiplexed primary cell");
    expect(table).toHaveTextContent("primary cell");
    expect(table).toHaveTextContent("custom classification");
    expect(table).toHaveTextContent("custom classification with data");
    expect(table).toHaveTextContent("zero-result term");
    expect(
      screen.getByRole("link", { name: "No targeted sample term" })
    ).toHaveAttribute(
      "href",
      expect.stringContaining("samples.targeted_sample_term.term_name!=*")
    );
    expect(
      screen.getByRole("link", { name: /starting term monocyte sample/ })
    ).toBeInTheDocument();

    const assayHeader = screen.getByRole("link", { name: "scRNA-seq" });
    expect(assayHeader.querySelector("span")).toHaveClass(
      "border-help-underline"
    );
  });

  it("shows the empty state when the X axis has no buckets", () => {
    const matrix = createMatrix([]);
    matrix.x = {
      ...matrix.x,
      preferred_assay_titles: wrapper([]),
    };

    renderAnalysis(matrix);

    expect(
      screen.getByText("No single-cell analysis to display.")
    ).toBeInTheDocument();
  });

  it("omits a classification with no sample-term buckets", () => {
    const matrix = createMatrix([
      {
        key: "no sample terms",
        doc_count: 0,
        "samples.sample_terms.term_name": wrapper([]),
      },
      createSampleClassBucket({
        classification: "primary cell",
        startingTerm: "bone marrow",
        targetedTerms: ["monocyte"],
      }),
    ]);

    renderAnalysis(matrix);

    const table = screen.getByRole("table");
    expect(table).not.toHaveTextContent("no sample terms");
    expect(table).toHaveTextContent("primary cell");
  });

  it("rejects malformed axis groupings", () => {
    const consoleError = jest
      .spyOn(console, "error")
      .mockImplementation(() => {});
    try {
      const noXGroups = createMatrix([]);
      noXGroups.x = { ...noXGroups.x, group_by: [] };
      expect(() => renderAnalysis(noXGroups)).toThrow(
        "No group-by property found for the X axis"
      );

      const noYGroups = createMatrix([]);
      noYGroups.y = { ...noYGroups.y, group_by: ["samples_class"] };
      expect(() => renderAnalysis(noYGroups)).toThrow(
        "No group-by properties found for the Y axis"
      );
    } finally {
      consoleError.mockRestore();
    }
  });
});

describe("single-cell analysis getServerSideProps", () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("returns matrix data from a valid backend response", async () => {
    const matrix = createMatrix([]);
    const getObject = jest
      .spyOn(FetchRequest.prototype, "getObject")
      .mockResolvedValue(
        ok<MatrixResults, ErrorObject>(makeMatrixResponse(matrix))
      );

    const result = await getServerSideProps(getServerSideContext());

    expect(getObject).toHaveBeenCalledWith(
      expect.stringContaining("/omnimatrix/?")
    );
    expect(result).toEqual({
      props: {
        matrix,
        pageContext: { title: "Single Cell Analysis" },
        isJson: false,
      },
    });
  });

  it("returns a gateway error for an invalid successful response", async () => {
    jest
      .spyOn(FetchRequest.prototype, "getObject")
      .mockResolvedValue(
        ok<MatrixResults, ErrorObject>(
          makeMatrixResponse(createMatrix([]), "UnexpectedType")
        )
      );

    const result = await getServerSideProps(getServerSideContext());

    expect(result).toMatchObject({
      props: {
        serverSideError: {
          code: 502,
          title: "Invalid server response",
        },
      },
    });
  });

  it("forwards backend errors to the page error props", async () => {
    const backendError: ErrorObject = {
      "@type": ["Error"],
      code: 503,
      description: "Backend unavailable",
      detail: "Retry later",
      errors: [],
      isError: true,
      status: "error",
      title: "Service unavailable",
    };
    jest
      .spyOn(FetchRequest.prototype, "getObject")
      .mockResolvedValue(err<MatrixResults, ErrorObject>(backendError));

    const result = await getServerSideProps(getServerSideContext());

    expect(result).toEqual({
      props: {
        serverSideError: backendError,
      },
    });
  });
});
