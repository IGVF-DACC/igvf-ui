import { render, screen } from "@testing-library/react";
import type { GetServerSidePropsContext } from "next";
import { generateErrorObject } from "../../lib/errors";
import FetchRequest from "../../lib/fetch-request";
import type { MatrixBucket, MatrixResultsObject } from "../../lib/matrix";
import { getPreferredAssayTitleDescriptionMap } from "../../lib/ontology-terms";
import Analysis, { getServerSideProps } from "../../pages/single-cell/analysis";

jest.mock("../../lib/ontology-terms", () => ({
  ...jest.requireActual("../../lib/ontology-terms"),
  getPreferredAssayTitleDescriptionMap: jest.fn(() => ({})),
}));

jest.mock("../no-collection-data", () => ({
  __esModule: true,
  default: () => <div>No collection data</div>,
}));

jest.mock("../page-preamble", () => ({
  __esModule: true,
  default: () => <div>Page preamble</div>,
}));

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
}: {
  classification: string;
  startingTerm: string;
  targetedTerms: string[];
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
            doc_count: 1,
            preferred_assay_titles: wrapper([
              { key: "scRNA-seq", doc_count: 1 },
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
      doc_count: 1,
      preferred_assay_titles: wrapper([{ key: "scRNA-seq", doc_count: 1 }]),
    },
    y: {
      group_by: [
        "samples_class",
        "samples.sample_terms.term_name",
        "samples.targeted_sample_term.term_name",
      ],
      doc_count: 1,
      samples_class: wrapper(sampleClassBuckets),
    },
  };
}

beforeEach(() => {
  jest.mocked(getPreferredAssayTitleDescriptionMap).mockReturnValue({});
});

afterEach(() => {
  jest.restoreAllMocks();
});

function renderAnalysis(matrix: MatrixResultsObject) {
  return render(
    <Analysis
      matrix={matrix}
      isJson={false}
      pageContext={{ title: "Single Cell Analysis" }}
    />
  );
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

    expect(screen.getByText("No collection data")).toBeInTheDocument();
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
        startingTerm: "bone marrow",
        targetedTerms: ["hematopoietic cell"],
      }),
    ]);

    renderAnalysis(matrix);

    expect(screen.getByRole("table")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "primary cell" })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: "organoid" })
    ).not.toBeInTheDocument();
  });

  it("shows the empty state without assay headers", () => {
    const matrix = createMatrix([]);
    matrix.x.preferred_assay_titles = wrapper([]);
    renderAnalysis(matrix);
    expect(screen.getByText("No collection data")).toBeInTheDocument();
  });

  it.each([
    ["x", [], "No group-by property found for the X axis"],
    ["y", [], "No group-by properties found for the Y axis"],
    ["y", ["samples_class"], "No group-by properties found for the Y axis"],
    [
      "y",
      ["samples_class", "samples.sample_terms.term_name"],
      "No group-by properties found for the Y axis",
    ],
  ] as const)("rejects incomplete %s groups (%j)", (axis, groups, message) => {
    const matrix = createMatrix([]);
    matrix[axis].group_by = [...groups];
    // React reports the expected render error to the console before rethrowing it.
    jest.spyOn(console, "error").mockImplementation(() => {});
    expect(() => renderAnalysis(matrix)).toThrow(message);
  });

  it("links assay and sample cells and skips assays outside the column map", () => {
    jest
      .mocked(getPreferredAssayTitleDescriptionMap)
      .mockReturnValue({ "scRNA-seq": "RNA sequencing description" });
    const missingTarget = "no_samples_targeted_sample_term";
    const matrix = createMatrix([
      { key: "organoid", doc_count: 0 },
      {
        key: "unrecognized class",
        doc_count: 2,
        "samples.sample_terms.term_name": wrapper([
          {
            key: "sample",
            doc_count: 2,
            "samples.targeted_sample_term.term_name": wrapper([
              {
                key: missingTarget,
                doc_count: 2,
                preferred_assay_titles: wrapper([
                  { key: "scRNA-seq", doc_count: 2 },
                  { key: "scATAC-seq", doc_count: 0 },
                  { key: "unlisted assay", doc_count: 1 },
                ]),
              },
            ]),
          },
        ]),
      },
    ]);
    matrix.x.preferred_assay_titles = wrapper([
      { key: "scRNA-seq", doc_count: 2 },
      { key: "scATAC-seq", doc_count: 0 },
    ]);
    renderAnalysis(matrix);

    expect(screen.getByRole("link", { name: "scRNA-seq" })).toHaveAttribute(
      "aria-describedby"
    );
    expect(
      screen
        .getByRole("link", { name: "No targeted sample term" })
        .getAttribute("href")
    ).toContain("samples.targeted_sample_term.term_name!=*");
    const dataLink = screen.getByRole("link", {
      name: "Cell for assay scRNA-seq, starting term sample, sample classification unrecognized class",
    });
    expect(dataLink.getAttribute("href")).toContain(
      "preferred_assay_titles=scRNA-seq"
    );
    expect(
      screen.queryByRole("link", {
        name: /^Cell for assay (scATAC-seq|unlisted assay)/,
      })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: "organoid" })
    ).not.toBeInTheDocument();
  });
});

describe("single-cell analysis server-side props", () => {
  const context = { req: { headers: {} } } as GetServerSidePropsContext;

  function mockResponse(response: unknown) {
    return jest.spyOn(FetchRequest.prototype, "getObject").mockResolvedValue({
      union: () => response,
    } as Awaited<ReturnType<FetchRequest["getObject"]>>);
  }

  it("requests the single-cell matrix and returns it as page props", async () => {
    const matrix = createMatrix([]);
    const request = mockResponse({ "@type": "Omnimatrix", matrix });
    await expect(getServerSideProps(context)).resolves.toEqual({
      props: {
        matrix,
        pageContext: { title: "Single Cell Analysis" },
        isJson: false,
      },
    });
    expect(request).toHaveBeenCalledWith(
      expect.stringMatching(/^\/omnimatrix\/\?.*&config=SingleCell$/)
    );
  });

  it("returns a bad gateway error for a malformed success response", async () => {
    mockResponse({});
    await expect(getServerSideProps(context)).resolves.toMatchObject({
      props: {
        serverSideError: { code: 502, title: "Invalid server response" },
      },
    });
  });

  it("passes through a backend error response", async () => {
    const error = generateErrorObject(
      503,
      "Unavailable",
      "Retry later",
      "Backend unavailable"
    );
    mockResponse(error);
    await expect(getServerSideProps(context)).resolves.toEqual({
      props: { serverSideError: error },
    });
  });
});
