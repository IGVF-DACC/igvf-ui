import { Auth0Context, initialContext } from "@auth0/auth0-react";
import { fireEvent, render, screen } from "@testing-library/react";
import { useContext } from "react";
import GlobalContext from "../global-context";
import NoCollectionData from "../no-collection-data";

function CollectionPage({ children }: { children: React.ReactNode }) {
  const context = useContext(GlobalContext);
  return (
    <GlobalContext.Provider value={{ ...context, page: { title: "files" } }}>
      {children}
    </GlobalContext.Provider>
  );
}

describe("NoCollectionData", () => {
  it("uses the page title and lets a signed-out user start signing in", () => {
    const loginWithRedirect = jest.fn().mockResolvedValue(undefined);

    render(
      <Auth0Context.Provider value={{ ...initialContext, loginWithRedirect }}>
        <CollectionPage>
          <NoCollectionData />
        </CollectionPage>
      </Auth0Context.Provider>
    );

    expect(screen.getByText("No files to display.")).toBeInTheDocument();
    expect(
      screen.getByText(/if you believe you should see files/)
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "accessing unreleased data" })
    ).toHaveAttribute("href", "/help/general-help/accessing-unreleased-data");
    fireEvent.click(screen.getByRole("button", { name: "sign in" }));
    expect(loginWithRedirect).toHaveBeenCalledWith({
      appState: {
        returnTo: `${window.location.pathname}${window.location.search}`,
      },
    });
  });

  it("uses an explicit title in both the message and the login hint", () => {
    render(
      <CollectionPage>
        <NoCollectionData pageTitle="file sets" />
      </CollectionPage>
    );

    expect(screen.getByText("No file sets to display.")).toBeInTheDocument();
    expect(
      screen.getByText(/if you believe you should see file sets/)
    ).toBeInTheDocument();
  });

  it.each([
    { isAuthenticated: true, displayLoginHint: true },
    { isAuthenticated: false, displayLoginHint: false },
  ])(
    "hides the login hint with auth=$isAuthenticated and hint=$displayLoginHint",
    ({ isAuthenticated, displayLoginHint }) => {
      render(
        <Auth0Context.Provider value={{ ...initialContext, isAuthenticated }}>
          <NoCollectionData
            pageTitle="files"
            displayLoginHint={displayLoginHint}
          />
        </Auth0Context.Provider>
      );

      expect(screen.getByText("No files to display.")).toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: "sign in" })
      ).not.toBeInTheDocument();
    }
  );
});
