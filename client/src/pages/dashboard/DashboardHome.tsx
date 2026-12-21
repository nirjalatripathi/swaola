
function DashboardHome() {
    return (
        <div className="dashboard-home">

            <section className="welcome-section">
                <h1>Welcome to Swaola! 👋</h1>
                <p>
                    Your learning journey starts here.
                    Upload your documents and let AI help you study smarter.
                </p>
            </section>

            <section className="dashboard-stats">

                <div className="stat-card">
                    <h3>My Documents</h3>
                    <p>0</p>
                    <span>Uploaded documents</span>
                </div>

                <div className="stat-card">
                    <h3>Workspaces</h3>
                    <p>0</p>
                    <span>Your study spaces</span>
                </div>

                <div className="stat-card">
                    <h3>AI Conversations</h3>
                    <p>0</p>
                    <span>Your learning chats</span>
                </div>

            </section>

            <section className="upload-section">
                <h2>Start Learning</h2>

                <div className="upload-card">
                    <h3>Upload Your First Document</h3>

                    <p>
                        Upload a PDF and start asking questions
                        about its content.
                    </p>

                    <button>
                        Upload Document
                    </button>
                </div>
            </section>

            <section className="recent-section">
                <h2>Recent Documents</h2>
                <p>You haven't uploaded any documents yet.</p>
            </section>

        </div>
    );
}

export default DashboardHome;